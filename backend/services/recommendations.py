"""Adaptive learning: analytics, weak topics, trends, recommendations, gamification.

All functions work on plain session dicts (StudySession.to_dict()).
Logic is rule-based with a small linear regression for hour prediction.
"""

from collections import defaultdict
from datetime import date, timedelta

import numpy as np

POINTS_CONFIG = {
    "complete_session": 10,
    "streak_7_days": 50,
    "finish_revision_day": 20,
    "perfect_rating": 15,
}

LEVELS = [
    (0, 100, "Beginner 📚"),
    (101, 300, "Consistent 💪"),
    (301, 600, "Dedicated 🔥"),
    (601, float("inf"), "Study Master 🏆"),
]

WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _session_date(session):
    try:
        return date.fromisoformat(session["date"])
    except (KeyError, TypeError, ValueError):
        return None


# ── Streaks ──────────────────────────────────────────────

def study_dates(sessions):
    days = set()
    for session in sessions:
        if float(session.get("completed_hours", 0) or 0) > 0:
            day = _session_date(session)
            if day:
                days.add(day)
    return sorted(days)


def calculate_streaks(sessions, today=None):
    today = today or date.today()
    days = study_dates(sessions)
    if not days:
        return {"current": 0, "best": 0, "last_study_date": "", "total_study_days": 0}

    best = running = 0
    previous = None
    for day in days:
        running = running + 1 if previous and day == previous + timedelta(days=1) else 1
        best = max(best, running)
        previous = day

    last = days[-1]
    if last in (today, today - timedelta(days=1)):
        current = 1
        for i in range(len(days) - 1, 0, -1):
            if days[i] == days[i - 1] + timedelta(days=1):
                current += 1
            else:
                break
    else:
        current = 0

    return {
        "current": current,
        "best": best,
        "last_study_date": last.isoformat(),
        "total_study_days": len(days),
    }


# ── Points, levels, badges ───────────────────────────────

def calculate_points(completed_hours, planned_hours, self_rating, session_type="study", streak=0):
    points = 0
    breakdown = []
    if planned_hours > 0 and completed_hours > 0 and completed_hours >= planned_hours * 0.8:
        points += POINTS_CONFIG["complete_session"]
        breakdown.append(f"+{POINTS_CONFIG['complete_session']} session completed")
    if completed_hours > 0 and session_type == "revision":
        points += POINTS_CONFIG["finish_revision_day"]
        breakdown.append(f"+{POINTS_CONFIG['finish_revision_day']} revision session")
    if completed_hours > 0 and int(self_rating) == 5:
        points += POINTS_CONFIG["perfect_rating"]
        breakdown.append(f"+{POINTS_CONFIG['perfect_rating']} perfect rating")
    if streak > 0 and streak % 7 == 0:
        points += POINTS_CONFIG["streak_7_days"]
        breakdown.append(f"+{POINTS_CONFIG['streak_7_days']} {streak}-day streak milestone!")
    return {"points_earned": points, "breakdown": breakdown}


def get_level(total_points):
    for minimum, maximum, name in LEVELS:
        if minimum <= total_points <= maximum:
            return name
    return LEVELS[-1][2]


def get_badges(stats):
    definitions = [
        ("first_session", "First Step", "Complete your first study session.", "🌱",
         stats["total_sessions"] >= 1),
        ("three_day_streak", "Getting Started", "Reach a 3-day study streak.", "🔥",
         stats["best_streak"] >= 3),
        ("seven_day_streak", "Week Warrior", "Reach a 7-day study streak.", "🏅",
         stats["best_streak"] >= 7),
        ("fourteen_day_streak", "Fortnight Focus", "Reach a 14-day study streak.", "💎",
         stats["best_streak"] >= 14),
        ("thirty_day_streak", "Consistency Champion", "Reach a 30-day study streak.", "👑",
         stats["best_streak"] >= 30),
        ("hundred_study_days", "Century Scholar", "Study on 100 different days.", "🎓",
         stats["total_study_days"] >= 100),
    ]
    return [
        {"id": i, "name": n, "description": d, "icon": ic, "earned": bool(e)}
        for i, n, d, ic, e in definitions
    ]


# ── Subject analytics and adaptive weights ───────────────

def _group_by_subject(sessions):
    grouped = defaultdict(list)
    for session in sessions:
        grouped[session["subject"]].append(session)
    for items in grouped.values():
        items.sort(key=lambda s: s.get("date", ""))
    return grouped


def subject_analytics(sessions):
    weights = adaptive_weights(sessions)
    grouped = _group_by_subject(sessions)
    result = {}
    for name, items in grouped.items():
        planned = sum(float(s.get("planned_hours", 0) or 0) for s in items)
        completed = sum(float(s.get("completed_hours", 0) or 0) for s in items)
        ratings = [int(s.get("self_rating", 3) or 3) for s in items]
        avg_completion = round(completed / planned, 2) if planned > 0 else 0.0
        avg_rating = round(sum(ratings) / len(ratings), 1) if ratings else 0.0
        trend = learning_trend(items)
        result[name] = {
            "total_planned_hours": round(planned, 2),
            "total_completed_hours": round(completed, 2),
            "avg_completion_rate": avg_completion,
            "avg_self_rating": avg_rating,
            "sessions_count": len(items),
            "weak_area": weights[name]["weak_area"],
            "weight_multiplier": weights[name]["multiplier"],
            "trend": trend["direction"],
            "trend_delta": trend["delta"],
        }
    return result


def adaptive_weights(sessions):
    """Adaptive multiplier per subject from completion rate and rating."""
    weights = {}
    grouped = _group_by_subject(sessions)
    for name, items in grouped.items():
        multiplier = 1.0
        weak_area = False
        avg_completion = 1.0
        avg_rating = 3.0
        for count, session in enumerate(items, start=1):
            completion = float(session.get("completion_rate") or 0)
            rating = int(session.get("self_rating", 3) or 3)
            avg_completion = round(((avg_completion * (count - 1)) + completion) / count, 2)
            avg_rating = round(((avg_rating * (count - 1)) + rating) / count, 2)
            if completion < 0.6 or rating < 3:
                multiplier = min(2.0, round(multiplier * 1.2, 2))
                weak_area = True
            elif completion >= 0.9 and rating >= 4:
                multiplier = max(0.8, round(multiplier * 0.95, 2))
                weak_area = False
        weights[name] = {
            "multiplier": multiplier,
            "weak_area": weak_area,
            "sessions_count": len(items),
            "avg_completion": avg_completion,
            "avg_rating": avg_rating,
        }
    return weights


# ── Weak topics and learning trends ──────────────────────

def weak_topic_detection(sessions):
    candidates = {"subject", "exam", "date", "planned", "completed", "rating",
                  "notes", "study", "revision", "session", "hours", "min", "and", "the",
                  "with", "for", "that", "this", "from", "about", "some", "more", "very",
                  "really", "still", "need", "needs", "got", "had", "was", "were", "not"}
    weights = adaptive_weights(sessions)
    grouped = _group_by_subject(sessions)
    result = []
    for name, items in grouped.items():
        ratings = [int(s.get("self_rating", 3) or 3) for s in items]
        planned = sum(float(s.get("planned_hours", 0) or 0) for s in items)
        completed = sum(float(s.get("completed_hours", 0) or 0) for s in items)
        avg_rating = round(sum(ratings) / len(ratings), 2)
        avg_completion = round(completed / planned, 2) if planned else 0.0
        if not weights[name]["weak_area"] and avg_rating >= 3.5:
            continue

        topics = defaultdict(int)
        for session in items:
            text = " ".join([
                session.get("struggled_with") or "",
                session.get("needs_revision") and (session.get("topics_covered") or "") or "",
            ]).lower()
            for word in text.replace(",", " ").replace(".", " ").replace(";", " ").split():
                word = word.strip()
                if len(word) > 3 and word.isalpha() and word not in candidates:
                    topics[word] += 1
        weak_topics = [w for w, _ in sorted(topics.items(), key=lambda kv: (-kv[1], kv[0]))[:5]]
        result.append({
            "subject": name,
            "avg_rating": avg_rating,
            "avg_completion_rate": avg_completion,
            "sessions_count": len(items),
            "weak_topics": weak_topics,
            "needs_revision_count": sum(1 for s in items if s.get("needs_revision")),
        })
    result.sort(key=lambda r: (r["avg_rating"], r["avg_completion_rate"]))
    return result


def learning_trend(sessions, subject=None):
    """Direction of recent performance from rating and completion rate."""
    items = [s for s in sessions if subject is None or s["subject"] == subject]
    items = sorted(items, key=lambda s: s.get("date", ""))
    if len(items) < 3:
        return {"direction": "stable", "delta": 0.0, "recent_avg": None, "previous_avg": None}
    scores = [
        (float(s.get("self_rating", 3) or 3) / 5 + float(s.get("completion_rate") or 0)) / 2
        for s in items
    ]
    half = len(scores) // 2
    previous = float(np.mean(scores[:half]))
    recent = float(np.mean(scores[half:]))
    delta = round(recent - previous, 3)
    if delta > 0.05:
        direction = "improving"
    elif delta < -0.05:
        direction = "declining"
    else:
        direction = "stable"
    return {
        "direction": direction,
        "delta": delta,
        "recent_avg": round(recent, 2),
        "previous_avg": round(previous, 2),
    }


def consistency_analysis(sessions, today=None):
    """Completion patterns by weekday and gaps between study days."""
    today = today or date.today()
    by_weekday = [
        {"weekday": i, "name": WEEKDAY_NAMES[i], "planned": 0.0, "completed": 0.0,
         "sessions": 0, "missed_sessions": 0}
        for i in range(7)
    ]
    for session in sessions:
        day = _session_date(session)
        if not day:
            continue
        bucket = by_weekday[day.weekday()]
        bucket["planned"] += float(session.get("planned_hours", 0) or 0)
        bucket["completed"] += float(session.get("completed_hours", 0) or 0)
        bucket["sessions"] += 1
        if float(session.get("completed_hours", 0) or 0) < float(session.get("planned_hours", 0) or 0) * 0.5:
            bucket["missed_sessions"] += 1

    for bucket in by_weekday:
        rate = bucket["completed"] / bucket["planned"] if bucket["planned"] > 0 else None
        bucket["completion_rate"] = round(rate, 2) if rate is not None else None
        bucket["avg_completed_hours"] = (
            round(bucket["completed"] / bucket["sessions"], 2) if bucket["sessions"] else 0.0
        )
        bucket["planned"] = round(bucket["planned"], 2)
        bucket["completed"] = round(bucket["completed"], 2)

    active = [b for b in by_weekday if b["sessions"] > 0]
    best_day = max(active, key=lambda b: b["avg_completed_hours"])["name"] if active else None
    worst_day = min(active, key=lambda b: b["completion_rate"] or 0)["name"] if active else None

    days = study_dates(sessions)
    longest_gap = 0
    for i in range(1, len(days)):
        longest_gap = max(longest_gap, (days[i] - days[i - 1]).days - 1)
    # Days since the last study day also count as a gap.
    if days:
        longest_gap = max(longest_gap, max(0, (today - days[-1]).days))

    missed_total = sum(b["missed_sessions"] for b in by_weekday)
    return {
        "by_weekday": by_weekday,
        "best_day": best_day,
        "most_missed_day": worst_day,
        "missed_sessions_total": missed_total,
        "longest_gap_days": longest_gap,
    }


# ── Recommendations ──────────────────────────────────────

def recommend_hours(subject, planned_hours, sessions):
    """Adaptive recommendation for one subject.

    If the student often completes only part of a plan, the system lowers the
    target to a reachable amount instead of adding more hours.
    """
    items = [s for s in sessions if s["subject"] == subject]
    if not items:
        return {
            "subject": subject,
            "originally_planned": planned_hours,
            "recommended_hours": planned_hours,
            "reason": "No history yet - using the original plan",
            "confidence": "low",
        }

    today = date.today()
    recent = []
    for session in items:
        day = _session_date(session)
        if day and 0 <= (today - day).days <= 7:
            recent.append(session)
    recent = recent or items[-5:]

    weighted = adaptive_weights(sessions).get(subject, {})
    multiplier = weighted.get("multiplier", 1.0)
    weak = weighted.get("weak_area", False)
    avg_completed = sum(float(s.get("completed_hours", 0) or 0) for s in recent) / len(recent)
    avg_rate = sum(
        float(s.get("completion_rate") or 0) for s in recent
    ) / len(recent)

    if avg_rate < 0.6:
        recommended = round(max(0.25, avg_completed), 2)
        reason = (
            f"You complete about {int(avg_rate * 100)}% of this plan. "
            "Set a reachable target instead of adding more hours."
        )
        confidence = "high"
    elif weak:
        recommended = round(planned_hours * multiplier, 2)
        reason = "Weak area: hours increased to build strength"
        confidence = "high"
    elif avg_rate >= 0.9:
        recommended = round(planned_hours * 1.05, 2)
        reason = "Great consistency: target slightly increased"
        confidence = "medium"
    else:
        recommended = planned_hours
        reason = "On track: keeping the original plan"
        confidence = "medium"

    recommended = max(0.0, min(round(recommended, 2), 4.0))
    return {
        "subject": subject,
        "originally_planned": planned_hours,
        "recommended_hours": recommended,
        "avg_completion_rate_7d": round(avg_rate, 2),
        "weak_area": weak,
        "weight_multiplier": multiplier,
        "reason": reason,
        "confidence": confidence,
    }


def predict_daily_hours(sessions, today=None):
    """Personalized realistic total study hours for today.

    Uses recent completed hours, a linear trend, and the weekday average.
    """
    today = today or date.today()
    if not sessions:
        return {"predicted_hours": 2.0, "method": "default", "reason": "No history yet"}

    daily = defaultdict(float)
    for session in sessions:
        day = _session_date(session)
        if day:
            daily[day] += float(session.get("completed_hours", 0) or 0)

    recent_days = [today - timedelta(days=i) for i in range(13, -1, -1) if (today - timedelta(days=i)) in daily]
    if len(recent_days) < 2:
        average = round(float(np.mean([s.get("completed_hours", 0) or 0 for s in sessions])), 2)
        return {
            "predicted_hours": max(0.5, min(8.0, average)),
            "method": "average",
            "reason": "Based on the average of completed sessions",
        }

    x = np.array([(d - recent_days[0]).days for d in recent_days], dtype=float)
    y = np.array([daily[d] for d in recent_days], dtype=float)
    try:
        slope, intercept = np.polyfit(x, y, 1)
    except (np.linalg.LinAlgError, ValueError):
        slope, intercept = 0.0, float(np.mean(y))

    trend_value = float(np.clip(slope, -0.5, 0.5)) * 7 + intercept + slope * (today - recent_days[0]).days
    weekday_days = [s for s in daily if s.weekday() == today.weekday()]
    weekday_value = float(np.mean([daily[d] for d in weekday_days])) if weekday_days else None
    base = max(0.25, trend_value)
    if weekday_value is not None:
        prediction = 0.7 * base + 0.3 * weekday_value
    else:
        prediction = base
    prediction = round(max(0.5, min(8.0, prediction)), 2)
    direction = "up" if slope > 0.05 else "down" if slope < -0.05 else "stable"
    return {
        "predicted_hours": prediction,
        "method": "linear_regression",
        "reason": f"Based on your last 14 active days and a {direction} trend",
    }


def study_recommendations(sessions, exams=None, plan=None, today=None):
    """What to study next: revisions due, weak subjects, and nearest exam."""
    today = today or date.today()
    exams = exams or []
    plan = plan or {}
    items = []

    # 1. Explicit "needs revision" notes.
    revision_items = defaultdict(int)
    for session in sessions:
        if session.get("needs_revision"):
            revision_items[session["subject"]] += 1
    for subject, count in revision_items.items():
        items.append({
            "subject": subject,
            "action": "Revise",
            "reason": f"You marked {count} session(s) as needing revision.",
            "priority": 100 + count,
        })

    # 2. Weak subjects.
    for weak in weak_topic_detection(sessions):
        topic_text = f" Focus on: {', '.join(weak['weak_topics'])}." if weak["weak_topics"] else ""
        items.append({
            "subject": weak["subject"],
            "action": "Practice more",
            "reason": (
                f"Average rating {weak['avg_rating']}/5 and completion "
                f"{int(weak['avg_completion_rate'] * 100)}%.{topic_text}"
            ),
            "priority": 80 + (5 - weak["avg_rating"]) * 5,
        })

    # 3. Nearest exam: study its subjects. An exam lasts until its end_date
    # (same as date for a one-day exam).
    upcoming = sorted(
        [e for e in exams if _to_iso(e.get("end_date") or e["date"]) >= today.isoformat()],
        key=lambda e: _to_iso(e.get("end_date") or e["date"]),
    )
    if upcoming:
        nearest = upcoming[0]
        days_left = (date.fromisoformat(_to_iso(nearest.get("end_date") or nearest["date"])) - today).days
        for subject in nearest.get("subjects", []):
            if any(i["subject"] == subject["name"] for i in items):
                continue
            items.append({
                "subject": subject["name"],
                "action": "Study",
                "reason": f"{nearest['name']} is in {days_left} day(s).",
                "priority": 50 + subject.get("difficulty", 3) * 5,
            })

    # 4. Today's planned sessions: add a recommendation with adjusted hours.
    today_sessions = plan.get(today.isoformat(), [])
    for session in today_sessions:
        rec = recommend_hours(session["subject"], session["hours"], sessions)
        rec["action"] = "Today"
        rec["priority"] = 60
        rec["reason"] = rec["reason"]
        items.append(rec)

    items.sort(key=lambda i: -i.get("priority", 0))
    return items[:10]


def _to_iso(value):
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str):
        return value[:10]
    return str(value)
