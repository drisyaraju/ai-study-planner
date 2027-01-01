from datetime import date

from flask import Blueprint, g, jsonify

from ..auth import login_required
from ..errors import ApiError
from ..models import Availability, Exam, Plan, StudySession, Subject, TimetableSlot, db
from ..services import scheduler
from ..services.recommendations import adaptive_weights
from ..validation import get_json, hhmm, integer, iso_date, number, require_fields, text

planner_bp = Blueprint("planner", __name__, url_prefix="/api")

DEFAULT_COLORS = ["#c084fc", "#f472b6", "#fb923c", "#34d399", "#38bdf8", "#facc15"]
DEFAULT_AVAILABILITY = 3.0
MAX_EXAM_RANGE_DAYS = 366


# ── Serialization helpers ────────────────────────────────

def _subjects_payload(raw_subjects, existing=None):
    if raw_subjects is None:
        return []
    if not isinstance(raw_subjects, list):
        raise ApiError("'subjects' must be a list")
    result = []
    for index, raw in enumerate(raw_subjects):
        if not isinstance(raw, dict):
            raise ApiError(f"subjects[{index}] must be an object")
        require_fields(raw, ["name"])
        prerequisites = raw.get("prerequisites") or []
        if not isinstance(prerequisites, list) or not all(isinstance(p, str) for p in prerequisites):
            raise ApiError(f"subjects[{index}].prerequisites must be a list of subject names")
        result.append({
            "name": text(raw["name"], f"subjects[{index}].name", 160),
            "difficulty": integer(raw.get("difficulty", 3), f"subjects[{index}].difficulty", 1, 5),
            "hours_per_day": number(raw.get("hours_per_day", 1.0), f"subjects[{index}].hours_per_day", 0.25, 8),
            "color": text(raw.get("color") or DEFAULT_COLORS[index % len(DEFAULT_COLORS)], f"subjects[{index}].color", 16),
            "importance": number(raw.get("importance", 1.0) or 1.0, f"subjects[{index}].importance", 0.5, 3),
            "prerequisites": [p.strip()[:160] for p in prerequisites if p.strip()],
        })
    names = [s["name"] for s in result]
    for subject in result:
        subject["prerequisites"] = [p for p in subject["prerequisites"] if p != subject["name"]]
    if len(set(names)) != len(names):
        raise ApiError("Subject names must be unique inside one exam")
    return result


def _user_exams_payload(user):
    return [
        {
            "name": exam.name,
            "date": exam.date,
            "end_date": exam.last_date,
            "revision_buffer": exam.revision_buffer,
            "subjects": [s.to_dict() for s in exam.subjects],
        }
        for exam in user.exams
    ]


def _user_availability(user):
    return {row.weekday: row.hours for row in user.availability}


def _user_timetable(user):
    return [slot.to_dict() for slot in user.timetable]


def _session_dicts(user):
    return [s.to_dict() for s in user.sessions]


def _active_plan(user):
    return Plan.query.filter_by(user_id=user.id, is_active=True).order_by(Plan.id.desc()).first()


# ── Exams and subjects ───────────────────────────────────

@planner_bp.get("/exams")
@login_required
def list_exams():
    return jsonify({"exams": [exam.to_dict() for exam in g.user.exams]})


@planner_bp.post("/exams")
@login_required
def create_exam():
    data = get_json()
    require_fields(data, ["name", "date"])
    start = iso_date(data["date"], "date")
    # An exam can last one day (default) or a range, for example final exams
    # from 10 January to 22 January.
    end = start
    if data.get("end_date"):
        end = iso_date(data["end_date"], "end_date")
    if end < start:
        raise ApiError("'end_date' must be on or after 'date'")
    if (end - start).days > MAX_EXAM_RANGE_DAYS:
        raise ApiError(f"Exam date range must be {MAX_EXAM_RANGE_DAYS} days or less")
    exam = Exam(
        user_id=g.user.id,
        name=text(data["name"], "name", 160),
        date=start,
        end_date=end,
        revision_buffer=integer(data.get("revision_buffer", 2), "revision_buffer", 0, 14),
    )
    for sub in _subjects_payload(data.get("subjects")):
        exam.subjects.append(Subject(**sub))
    db.session.add(exam)
    db.session.commit()
    return jsonify({"exam": exam.to_dict()}), 201


@planner_bp.put("/exams/<int:exam_id>")
@login_required
def update_exam(exam_id):
    exam = Exam.query.filter_by(id=exam_id, user_id=g.user.id).first()
    if exam is None:
        raise ApiError("Exam not found", 404)
    data = get_json()
    if "name" in data:
        exam.name = text(data["name"], "name", 160)
    new_start = exam.date
    if "date" in data:
        new_start = iso_date(data["date"], "date", allow_past=True)
    new_end = exam.last_date
    if "end_date" in data:
        new_end = (
            new_start if data["end_date"] in (None, "")
            else iso_date(data["end_date"], "end_date", allow_past=True)
        )
    if new_end < new_start:
        if "end_date" in data:
            raise ApiError("'end_date' must be on or after 'date'")
        # Only the start date moved past the old end date: make it a one-day exam.
        new_end = new_start
    if (new_end - new_start).days > MAX_EXAM_RANGE_DAYS:
        raise ApiError(f"Exam date range must be {MAX_EXAM_RANGE_DAYS} days or less")
    exam.date = new_start
    exam.end_date = new_end
    if "revision_buffer" in data:
        exam.revision_buffer = integer(data["revision_buffer"], "revision_buffer", 0, 14)
    if "subjects" in data:
        exam.subjects.clear()
        db.session.flush()
        for sub in _subjects_payload(data["subjects"]):
            exam.subjects.append(Subject(**sub))
    db.session.commit()
    return jsonify({"exam": exam.to_dict()})


@planner_bp.delete("/exams/<int:exam_id>")
@login_required
def delete_exam(exam_id):
    exam = Exam.query.filter_by(id=exam_id, user_id=g.user.id).first()
    if exam is None:
        raise ApiError("Exam not found", 404)
    db.session.delete(exam)
    db.session.commit()
    return jsonify({"success": True})


# ── Availability (daily study hours) ─────────────────────

@planner_bp.get("/availability")
@login_required
def get_availability():
    stored = _user_availability(g.user)
    return jsonify({
        "availability": {str(day): stored.get(day, DEFAULT_AVAILABILITY) for day in range(7)}
    })


@planner_bp.put("/availability")
@login_required
def set_availability():
    data = get_json()
    raw = data.get("availability")
    if not isinstance(raw, dict):
        raise ApiError("'availability' must be an object with weekday keys 0 to 6")
    cleaned = {}
    for day in range(7):
        if str(day) in raw:
            cleaned[day] = number(raw[str(day)], f"availability.{day}", 0, 16)
    existing = {row.weekday: row for row in g.user.availability}
    for day, hours in cleaned.items():
        if day in existing:
            existing[day].hours = hours
        else:
            db.session.add(Availability(user_id=g.user.id, weekday=day, hours=hours))
    db.session.commit()
    stored = _user_availability(g.user)
    return jsonify({
        "availability": {str(day): stored.get(day, DEFAULT_AVAILABILITY) for day in range(7)}
    })


# ── Class timetable ──────────────────────────────────────

@planner_bp.get("/timetable")
@login_required
def list_timetable():
    return jsonify({"timetable": _user_timetable(g.user)})


@planner_bp.post("/timetable")
@login_required
def create_timetable_slot():
    data = get_json()
    require_fields(data, ["weekday", "start_time", "end_time"])
    weekday = integer(data["weekday"], "weekday", 0, 6)
    start = hhmm(data["start_time"], "start_time")
    end = hhmm(data["end_time"], "end_time")
    if end <= start:
        raise ApiError("'end_time' must be after 'start_time'")
    slot = TimetableSlot(
        user_id=g.user.id,
        weekday=weekday,
        start_time=start,
        end_time=end,
        label=text(data.get("label") or "College", "label", 120, required=False) or "College",
    )
    db.session.add(slot)
    db.session.commit()
    return jsonify({"slot": slot.to_dict()}), 201


@planner_bp.delete("/timetable/<int:slot_id>")
@login_required
def delete_timetable_slot(slot_id):
    slot = TimetableSlot.query.filter_by(id=slot_id, user_id=g.user.id).first()
    if slot is None:
        raise ApiError("Timetable slot not found", 404)
    db.session.delete(slot)
    db.session.commit()
    return jsonify({"success": True})


# ── Plan generation and rescheduling ─────────────────────

@planner_bp.post("/plan/generate")
@login_required
def generate_plan():
    data = get_json()
    mood = (data.get("mood") or "normal").lower()
    if mood not in scheduler.MOOD_MULTIPLIERS:
        raise ApiError("'mood' must be tired, normal or focused")

    exams = _user_exams_payload(g.user)
    upcoming = [e for e in exams if e["end_date"] >= date.today()]
    if not upcoming:
        raise ApiError("Add at least one exam with a future date first")

    sessions = _session_dicts(g.user)
    weights = adaptive_weights(sessions)
    plan = scheduler.generate_plan(
        exams,
        availability=_user_availability(g.user),
        timetable=_user_timetable(g.user),
        mood=mood,
        subject_stats=weights,
    )
    if not plan:
        raise ApiError("No free study hours found. Check your daily availability and timetable.")

    Plan.query.filter_by(user_id=g.user.id, is_active=True).update({"is_active": False})
    record = Plan(user_id=g.user.id, mood=mood, is_active=True, data=plan)
    db.session.add(record)
    db.session.commit()

    total_hours = round(sum(s["hours"] for sessions_list in plan.values() for s in sessions_list), 2)
    return jsonify({
        "success": True,
        "plan_id": record.id,
        "mood": mood,
        "total_days_planned": len(plan),
        "total_hours": total_hours,
        "plan": plan,
    }), 201


@planner_bp.get("/plan/current")
@login_required
def current_plan():
    record = _active_plan(g.user)
    if record is None:
        return jsonify({"plan": {}, "plan_id": None, "mood": None})
    return jsonify({
        "plan": record.data or {},
        "plan_id": record.id,
        "mood": record.mood,
        "created_at": record.created_at.isoformat(),
    })


@planner_bp.post("/plan/reschedule")
@login_required
def reschedule():
    data = get_json()
    require_fields(data, ["date", "subject", "missed_hours"])
    missed_date = iso_date(data["date"], "date", allow_past=True).isoformat()
    subject = text(data["subject"], "subject", 160)
    missed_hours = number(data["missed_hours"], "missed_hours", 0.25, 12)

    record = _active_plan(g.user)
    if record is None:
        raise ApiError("Generate a plan first", 404)

    plan = record.data or {}
    if missed_date not in plan:
        raise ApiError("No plan exists for that date")

    updated, placed, unplaced = scheduler.reschedule_missed(
        plan,
        missed_date,
        subject,
        missed_hours,
        availability=_user_availability(g.user),
        timetable=_user_timetable(g.user),
    )
    record.data = updated
    db.session.commit()
    return jsonify({
        "success": True,
        "rescheduled_hours": placed,
        "unplaced_hours": unplaced,
        "plan": updated,
    })
