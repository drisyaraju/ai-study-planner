from datetime import date

from flask import Blueprint, g, jsonify, request

from ..auth import login_required
from ..errors import ApiError
from ..models import StudySession, db
from ..services.recommendations import calculate_points, calculate_streaks, get_level
from ..validation import get_json, integer, iso_date, number, require_fields, text

sessions_bp = Blueprint("sessions", __name__, url_prefix="/api/sessions")


@sessions_bp.get("")
@login_required
def list_sessions():
    limit = request.args.get("limit", default=100, type=int)
    limit = max(1, min(limit or 100, 500))
    rows = (
        StudySession.query.filter_by(user_id=g.user.id)
        .order_by(StudySession.date.desc(), StudySession.id.desc())
        .limit(limit)
        .all()
    )
    return jsonify({"sessions": [s.to_dict() for s in reversed(rows)]})


@sessions_bp.post("")
@login_required
def log_session():
    data = get_json()
    require_fields(data, ["subject", "planned_hours", "completed_hours"])

    subject = text(data["subject"], "subject", 160)
    exam_name = text(data.get("exam") or "", "exam", 160, required=False)
    planned_hours = number(data["planned_hours"], "planned_hours", 0, 24)
    completed_hours = number(data["completed_hours"], "completed_hours", 0, 24)
    # Quick save has no rating yet, so use a neutral 3 of 5.
    self_rating = integer(data.get("self_rating") if data.get("self_rating") is not None else 3,
                          "self_rating", 1, 5)
    session_type = data.get("session_type") or "study"
    if session_type not in ("study", "revision"):
        raise ApiError("'session_type' must be 'study' or 'revision'")
    session_date = iso_date(data.get("date") or date.today().isoformat(), "date", allow_past=True)
    duration_minutes = integer(data.get("duration_minutes"), "duration_minutes", 0, 1440, required=False)
    needs_revision = data.get("needs_revision", False)
    if not isinstance(needs_revision, bool):
        raise ApiError("'needs_revision' must be true or false")

    session = StudySession(
        user_id=g.user.id,
        subject=subject,
        exam=exam_name,
        date=session_date,
        planned_hours=planned_hours,
        completed_hours=completed_hours,
        self_rating=self_rating,
        session_type=session_type,
        completion_rate=round(completed_hours / planned_hours, 2) if planned_hours > 0 else 0.0,
        duration_minutes=duration_minutes,
        topics_covered=text(data.get("topics_covered") or "", "topics_covered", 2000, required=False),
        concepts_understood=text(data.get("concepts_understood") or "", "concepts_understood", 2000, required=False),
        struggled_with=text(data.get("struggled_with") or "", "struggled_with", 2000, required=False),
        needs_revision=needs_revision,
    )

    # Streak milestone bonus is awarded once, on the first completed session
    # that reaches a new multiple of seven.
    existing = [s.to_dict() for s in g.user.sessions]
    before = calculate_streaks(existing)
    after = calculate_streaks(existing + [session.to_dict()])
    newly_active_day = completed_hours > 0 and before["last_study_date"] != session_date.isoformat()
    milestone = newly_active_day and after["current"] > 0 and after["current"] % 7 == 0

    points = calculate_points(
        completed_hours=completed_hours,
        planned_hours=planned_hours,
        self_rating=self_rating,
        session_type=session_type,
        streak=after["current"] if milestone else 0,
    )
    session.points_earned = points["points_earned"]
    session.points_breakdown = points["breakdown"]
    db.session.add(session)
    db.session.commit()

    all_sessions = existing + [session.to_dict()]
    total_points = sum(int(s.get("points_earned", 0) or 0) for s in all_sessions)
    return jsonify({
        "success": True,
        "session": session.to_dict(),
        "points": points,
        "streak": calculate_streaks(all_sessions),
        "total_points": total_points,
        "level": get_level(total_points),
    }), 201


@sessions_bp.post("/autosave")
@login_required
def autosave_focus():
    """Add stopwatch focus time to one auto-saved session for today.

    The Focus stopwatch calls this every minute and when the page closes. The
    auto-saved session gets no points. The full session is logged later with
    the normal session form, and clear_autosave removes this row.
    """
    data = get_json()
    seconds = number(data.get("seconds"), "seconds", 1, 3600)
    subject = text(data.get("subject") or "General study", "subject", 160)
    exam_name = text(data.get("exam") or "", "exam", 160, required=False)
    session_type = data.get("session_type") or "study"
    if session_type not in ("study", "revision"):
        raise ApiError("'session_type' must be 'study' or 'revision'")

    today = date.today()
    session = (
        StudySession.query.filter_by(
            user_id=g.user.id,
            date=today,
            subject=subject,
            exam=exam_name,
            session_type=session_type,
            autosaved=True,
        )
        .order_by(StudySession.id.desc())
        .first()
    )
    if session is None:
        session = StudySession(
            user_id=g.user.id,
            subject=subject,
            exam=exam_name,
            date=today,
            planned_hours=0.0,
            completed_hours=0.0,
            self_rating=3,
            session_type=session_type,
            completion_rate=0.0,
            duration_minutes=0,
            autosaved=True,
        )
        db.session.add(session)

    minutes_add = max(1, round(seconds / 60))
    session.duration_minutes = min(1440, (session.duration_minutes or 0) + minutes_add)
    hours = max(0.01, round(session.duration_minutes / 60, 2))
    session.completed_hours = min(24.0, hours)
    session.planned_hours = session.completed_hours
    session.completion_rate = 1.0
    db.session.commit()
    return jsonify({"session": session.to_dict()}), 201


@sessions_bp.delete("/autosave")
@login_required
def clear_autosave():
    rows = StudySession.query.filter_by(user_id=g.user.id, autosaved=True).all()
    for row in rows:
        db.session.delete(row)
    db.session.commit()
    return jsonify({"success": True, "deleted": len(rows)})


@sessions_bp.put("/<int:session_id>/note")
@login_required
def update_note(session_id):
    session = StudySession.query.filter_by(id=session_id, user_id=g.user.id).first()
    if session is None:
        raise ApiError("Session not found", 404)
    data = get_json()
    for field in ("topics_covered", "concepts_understood", "struggled_with"):
        if field in data:
            setattr(session, field, text(data[field] or "", field, 2000, required=False))
    if "needs_revision" in data:
        if not isinstance(data["needs_revision"], bool):
            raise ApiError("'needs_revision' must be true or false")
        session.needs_revision = data["needs_revision"]
    db.session.commit()
    return jsonify({"session": session.to_dict()})


@sessions_bp.delete("/<int:session_id>")
@login_required
def delete_session(session_id):
    session = StudySession.query.filter_by(id=session_id, user_id=g.user.id).first()
    if session is None:
        raise ApiError("Session not found", 404)
    db.session.delete(session)
    db.session.commit()
    return jsonify({"success": True})
