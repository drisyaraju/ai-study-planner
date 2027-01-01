"""Dashboard analytics built from logged study sessions and the active plan."""

from collections import defaultdict
from datetime import date, timedelta

from .recommendations import WEEKDAY_NAMES, learning_trend, subject_analytics


def _date(session):
    try:
        return date.fromisoformat(session["date"])
    except (KeyError, TypeError, ValueError):
        return None


def daily_trend(sessions, days=7, today=None):
    today = today or date.today()
    totals = defaultdict(lambda: {"planned": 0.0, "completed": 0.0})
    for session in sessions:
        day = _date(session)
        if day:
            totals[day]["planned"] += float(session.get("planned_hours", 0) or 0)
            totals[day]["completed"] += float(session.get("completed_hours", 0) or 0)
    result = []
    for offset in range(days - 1, -1, -1):
        day = today - timedelta(days=offset)
        planned = round(totals[day]["planned"], 2)
        completed = round(totals[day]["completed"], 2)
        result.append({
            "date": day.isoformat(),
            "label": day.strftime("%b %d"),
            "planned": planned,
            "completed": completed,
            "completion_rate": round(completed / planned, 2) if planned > 0 else 0,
        })
    return result


def weekly_trend(sessions, weeks=8, today=None):
    today = today or date.today()
    monday = today - timedelta(days=today.weekday())
    totals = defaultdict(lambda: {"planned": 0.0, "completed": 0.0})
    for session in sessions:
        day = _date(session)
        if day:
            week_start = day - timedelta(days=day.weekday())
            totals[week_start]["planned"] += float(session.get("planned_hours", 0) or 0)
            totals[week_start]["completed"] += float(session.get("completed_hours", 0) or 0)
    result = []
    for offset in range(weeks - 1, -1, -1):
        start = monday - timedelta(weeks=offset)
        planned = round(totals[start]["planned"], 2)
        completed = round(totals[start]["completed"], 2)
        result.append({
            "week_start": start.isoformat(),
            "label": start.strftime("%b %d"),
            "planned": planned,
            "completed": completed,
            "completion_rate": round(completed / planned, 2) if planned > 0 else 0,
        })
    return result


def monthly_trend(sessions, months=6, today=None):
    today = today or date.today()
    totals = defaultdict(lambda: {"planned": 0.0, "completed": 0.0})
    for session in sessions:
        day = _date(session)
        if day:
            key = (day.year, day.month)
            totals[key]["planned"] += float(session.get("planned_hours", 0) or 0)
            totals[key]["completed"] += float(session.get("completed_hours", 0) or 0)
    result = []
    year, month = today.year, today.month
    keys = []
    for _ in range(months):
        keys.append((year, month))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    for key in reversed(keys):
        planned = round(totals[key]["planned"], 2)
        completed = round(totals[key]["completed"], 2)
        result.append({
            "month": f"{key[0]:04d}-{key[1]:02d}",
            "label": date(key[0], key[1], 1).strftime("%b %Y"),
            "planned": planned,
            "completed": completed,
            "completion_rate": round(completed / planned, 2) if planned > 0 else 0,
        })
    return result


def most_productive_days(sessions):
    buckets = [{"weekday": i, "name": WEEKDAY_NAMES[i], "total_hours": 0.0,
                "sessions": 0, "avg_hours": 0.0} for i in range(7)]
    for session in sessions:
        day = _date(session)
        if not day:
            continue
        bucket = buckets[day.weekday()]
        bucket["total_hours"] += float(session.get("completed_hours", 0) or 0)
        bucket["sessions"] += 1
    for bucket in buckets:
        bucket["total_hours"] = round(bucket["total_hours"], 2)
        bucket["avg_hours"] = (
            round(bucket["total_hours"] / bucket["sessions"], 2) if bucket["sessions"] else 0.0
        )
    best = max(buckets, key=lambda b: b["total_hours"])
    return {"by_weekday": buckets, "best_day": best["name"] if best["sessions"] else None}


def weak_subjects_with_trends(sessions):
    grouped = defaultdict(list)
    for session in sessions:
        grouped[session["subject"]].append(session)
    weights = subject_analytics(sessions)
    result = []
    for subject, info in weights.items():
        if not info["weak_area"]:
            continue
        trend = learning_trend(grouped[subject])
        result.append({
            "subject": subject,
            "avg_self_rating": info["avg_self_rating"],
            "avg_completion_rate": info["avg_completion_rate"],
            "trend": trend["direction"],
            "trend_delta": trend["delta"],
        })
    result.sort(key=lambda r: r["avg_self_rating"])
    return result


def exam_prep_progress(exams, sessions, plan=None, today=None):
    """Preparation progress for each exam from the plan and logged sessions."""
    today = today or date.today()
    plan = plan or {}
    result = []
    planned_by_exam = defaultdict(float)
    completed_by_exam = defaultdict(float)
    completed_by_exam_subject = defaultdict(float)

    for sessions_list in plan.values():
        for session in sessions_list:
            planned_by_exam[session["exam"]] += float(session.get("hours", 0) or 0)
    for session in sessions:
        completed_by_exam[session.get("exam", "")] += float(session.get("completed_hours", 0) or 0)
        completed_by_exam_subject[(session.get("exam", ""), session.get("subject", ""))] += float(
            session.get("completed_hours", 0) or 0
        )

    for exam in exams:
        exam_date = exam["date"]
        exam_date = exam_date if isinstance(exam_date, date) else date.fromisoformat(str(exam_date)[:10])
        exam_end = exam.get("end_date") or exam["date"]
        exam_end = exam_end if isinstance(exam_end, date) else date.fromisoformat(str(exam_end)[:10])
        days_left = (exam_end - today).days
        planned = round(planned_by_exam.get(exam["name"], 0.0), 2)
        completed = round(completed_by_exam.get(exam["name"], 0.0), 2)
        subjects = []
        for subject in exam.get("subjects", []):
            subject_planned = 0.0
            for sessions_list in plan.values():
                for session in sessions_list:
                    if session["exam"] == exam["name"] and session["subject"] == subject["name"]:
                        subject_planned += float(session.get("hours", 0) or 0)
            subject_completed = completed_by_exam_subject.get((exam["name"], subject["name"]), 0.0)
            subjects.append({
                "subject": subject["name"],
                "planned_hours": round(subject_planned, 2),
                "completed_hours": round(subject_completed, 2),
                "progress": round(subject_completed / subject_planned, 2) if subject_planned else 0,
            })
        result.append({
            "exam": exam["name"],
            "date": exam_date.isoformat(),
            "end_date": exam_end.isoformat(),
            "days_left": days_left,
            "planned_hours": planned,
            "completed_hours": completed,
            "progress": round(completed / planned, 2) if planned > 0 else 0,
            "subjects": subjects,
        })
    return result
