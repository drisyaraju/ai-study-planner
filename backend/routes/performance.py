from datetime import date, timedelta

from flask import Blueprint, g, jsonify

from ..auth import login_required
from ..models import Plan, StudySession
from ..services import analytics
from ..services.recommendations import (
    calculate_streaks,
    consistency_analysis,
    get_badges,
    get_level,
    learning_trend,
    predict_daily_hours,
    recommend_hours,
    study_recommendations,
    subject_analytics,
    weak_topic_detection,
)
from ..validation import get_json

performance_bp = Blueprint("performance", __name__, url_prefix="/api")


def _sessions(user):
    rows = (
        StudySession.query.filter_by(user_id=user.id)
        .order_by(StudySession.date.asc(), StudySession.id.asc())
        .all()
    )
    return [s.to_dict() for s in rows]


def _active_plan(user):
    record = Plan.query.filter_by(user_id=user.id, is_active=True).order_by(Plan.id.desc()).first()
    return (record.data or {}) if record else {}


def _exams(user):
    return [
        {
            "name": e.name,
            "date": e.date.isoformat(),
            "revision_buffer": e.revision_buffer,
            "subjects": [s.to_dict() for s in e.subjects],
        }
        for e in user.exams
    ]


@performance_bp.get("/dashboard")
@login_required
def dashboard():
    today = date.today()
    sessions = _sessions(g.user)
    plan = _active_plan(g.user)
    exams = _exams(g.user)
    streak = calculate_streaks(sessions)
    total_points = sum(int(s.get("points_earned", 0) or 0) for s in sessions)
    total_completed = round(sum(float(s.get("completed_hours", 0) or 0) for s in sessions), 2)
    badges = get_badges({
        "total_sessions": len(sessions),
        "best_streak": streak["best"],
        "total_study_days": streak["total_study_days"],
    })

    today_sessions = plan.get(today.isoformat(), [])
    today_logged = [s for s in sessions if s["date"] == today.isoformat()]
    today_completed = round(sum(float(s.get("completed_hours", 0) or 0) for s in today_logged), 2)
    today_planned = round(sum(float(s.get("hours", 0) or 0) for s in today_sessions), 2)

    upcoming = []
    for exam in exams:
        exam_end = date.fromisoformat(exam.get("end_date") or exam["date"])
        days_left = (exam_end - today).days
        if days_left >= 0:
            upcoming.append({
                "name": exam["name"],
                "date": exam["date"],
                "end_date": exam_end.isoformat(),
                "days_left": days_left,
                "subjects": len(exam["subjects"]),
                "crash_mode": 0 <= days_left <= 3,
            })
    upcoming.sort(key=lambda e: e["days_left"])

    weak_topics = weak_topic_detection(sessions)
    recommendations = study_recommendations(sessions, exams, plan, today)
    today_adjusted = [
        recommend_hours(s["subject"], s["hours"], sessions) for s in today_sessions
    ]

    return jsonify({
        "dashboard": {
            "date": today.isoformat(),
            "streak": streak,
            "total_points": total_points,
            "level": get_level(total_points),
            "badges": badges,
            "total_sessions": len(sessions),
            "total_completed_hours": total_completed,
            "total_study_days": streak["total_study_days"],
            "today": {
                "sessions": today_sessions,
                "planned_hours": today_planned,
                "completed_hours": today_completed,
                "progress": round(today_completed / today_planned, 2) if today_planned else 0,
                "logged_count": len(today_logged),
            },
            "upcoming_exams": upcoming,
            "subject_analytics": subject_analytics(sessions),
            "weak_topics": weak_topics,
            "weak_subjects": [w["subject"] for w in weak_topics],
            "recommendations": recommendations,
            "today_adjusted": today_adjusted,
            "predicted_hours": predict_daily_hours(sessions, today),
            "daily_chart": analytics.daily_trend(sessions, 7, today),
            "has_plan": bool(plan),
            "has_sessions": bool(sessions),
        }
    })


@performance_bp.get("/analytics")
@login_required
def full_analytics():
    today = date.today()
    sessions = _sessions(g.user)
    plan = _active_plan(g.user)
    exams = _exams(g.user)
    return jsonify({
        "analytics": {
            "daily": analytics.daily_trend(sessions, 30, today),
            "weekly": analytics.weekly_trend(sessions, 8, today),
            "monthly": analytics.monthly_trend(sessions, 6, today),
            "subject_analytics": subject_analytics(sessions),
            "planned_vs_actual": analytics.daily_trend(sessions, 14, today),
            "productive_days": analytics.most_productive_days(sessions),
            "weak_subjects": analytics.weak_subjects_with_trends(sessions),
            "weak_topics": weak_topic_detection(sessions),
            "exam_progress": analytics.exam_prep_progress(exams, sessions, plan, today),
            "consistency": consistency_analysis(sessions, today),
            "learning_trend": learning_trend(sessions),
            "predicted_hours": predict_daily_hours(sessions, today),
        }
    })


@performance_bp.get("/recommendations")
@login_required
def recommendations():
    sessions = _sessions(g.user)
    return jsonify({
        "recommendations": study_recommendations(sessions, _exams(g.user), _active_plan(g.user)),
        "weak_topics": weak_topic_detection(sessions),
        "predicted_hours": predict_daily_hours(sessions),
    })


@performance_bp.post("/recommend")
@login_required
def recommend_for_sessions():
    data = get_json()
    raw = data.get("sessions")
    if not isinstance(raw, list):
        from ..errors import ApiError
        raise ApiError("'sessions' must be a list")
    sessions = _sessions(g.user)
    results = []
    for item in raw:
        if not isinstance(item, dict) or "subject" not in item:
            from ..errors import ApiError
            raise ApiError("Each session needs a 'subject'")
        results.append(recommend_hours(item["subject"], float(item.get("hours", 1.0)), sessions))
    return jsonify({"recommendations": results})
