"""Constraint-based study scheduler.

Rules:
- Each day gets at most the student's free hours (availability minus timetable),
  scaled by a rest ratio so the plan is realistic and leaves breaks.
- Priority = difficulty * importance * urgency (1 / days left) * performance weight.
- Per-subject daily cap of 2.5h. Crash mode (<= 3 days) raises the cap and weight.
- Mood only changes today's hours, never the whole plan.
- Revision days use +20% hours; spaced reviews revisit material after 1, 3, 7 days.
- A subject with prerequisites is not scheduled before its prerequisites start.
- An exam can last one day (`date`) or several days (`date` to `end_date`, for
  example final exams from 10 January to 22 January). The plan runs until the
  last exam day. Days inside the exam window, and the revision buffer before the
  last day, are revision days.
"""

import math
from datetime import date, timedelta

MAX_HOURS_PER_SUBJECT_PER_DAY = 2.5
CRASH_MODE_THRESHOLD_DAYS = 3
CRASH_MODE_BOOST = 1.3
REVISION_HOURS_MULTIPLIER = 1.2
REST_RATIO = 0.9  # leave 10% of free time as rest
MAX_DAILY_HOURS = 8.0
MIN_SESSION_HOURS = 0.25
DEFAULT_AVAILABILITY_HOURS = 3.0
MOOD_MULTIPLIERS = {"tired": 0.6, "normal": 1.0, "focused": 1.3}
SPACED_REVIEW_INTERVALS = (1, 3, 7)
REVIEW_BASE_HOURS = 0.25
REVIEW_WEAK_HOURS = 0.5


def _to_date(value):
    if isinstance(value, date):
        return value
    return date.fromisoformat(value)


def _minutes(hhmm):
    hours, minutes = hhmm.split(":")
    return int(hours) * 60 + int(minutes)


def _timetable_hours_on(day, timetable):
    weekday = day.weekday()
    total = 0.0
    for slot in timetable:
        if slot["weekday"] != weekday:
            continue
        minutes = _minutes(slot["end_time"]) - _minutes(slot["start_time"])
        if minutes > 0:
            total += minutes / 60
    return total


def free_hours_for_day(day, availability, timetable=None):
    """Hours the student can realistically study on this day."""
    weekday = day.weekday()
    available = float(availability.get(weekday, DEFAULT_AVAILABILITY_HOURS))
    busy = _timetable_hours_on(day, timetable or [])
    free = max(0.0, available - busy)
    usable = min(MAX_DAILY_HOURS, free * REST_RATIO)
    return round(usable, 2)


def hard_free_hours_for_day(day, availability, timetable=None):
    """Absolute free hours without the rest ratio (used when rescheduling)."""
    weekday = day.weekday()
    available = float(availability.get(weekday, DEFAULT_AVAILABILITY_HOURS))
    busy = _timetable_hours_on(day, timetable or [])
    return round(min(MAX_DAILY_HOURS, max(0.0, available - busy)), 2)


def apply_mood(hours, mood):
    factor = MOOD_MULTIPLIERS.get((mood or "normal").lower(), 1.0)
    return round(hours * factor, 2)


def calculate_priority(difficulty, importance, days_left, performance_weight=1.0):
    if days_left <= 0:
        return 0.0
    return round(
        difficulty * importance * (1.0 / days_left) * performance_weight, 4
    )


def is_crash_mode(days_left):
    return 0 < days_left <= CRASH_MODE_THRESHOLD_DAYS


def _prerequisite_ranks(subjects):
    """Rank subjects so prerequisites come before dependent subjects."""
    names = {s["name"] for s in subjects}
    ranks = {}

    def visit(name, trail):
        if name in ranks:
            return ranks[name]
        subject = next((s for s in subjects if s["name"] == name), None)
        if subject is None:
            return 0
        prereqs = [p for p in (subject.get("prerequisites") or []) if p in names]
        prereqs = [p for p in prereqs if p not in trail and p != name]
        if not prereqs:
            ranks[name] = 0
            return 0
        rank = 1 + max(visit(p, trail | {name}) for p in prereqs)
        ranks[name] = rank
        return rank

    for subject in subjects:
        visit(subject["name"], set())
    return ranks


def _allocate(pool, demands):
    """Distribute pool hours by weight, respecting caps, in 0.25h steps.

    demands: list of dicts with key, weight, cap.
    Returns {key: hours}.
    """
    allocation = {d["key"]: 0.0 for d in demands}
    step = MIN_SESSION_HOURS
    remaining = math.floor(pool / step + 1e-9) * step
    while remaining >= step:
        open_demands = [
            d for d in demands
            if d["weight"] > 0 and d["cap"] - allocation[d["key"]] >= step
        ]
        if not open_demands:
            break
        total_weight = sum(d["weight"] for d in open_demands)
        progressed = False
        for d in open_demands:
            if remaining < step:
                break
            share = remaining * (d["weight"] / total_weight)
            room = d["cap"] - allocation[d["key"]]
            add = math.floor(min(share, room, remaining) / step + 1e-9) * step
            if add < step and room >= step and remaining >= step:
                add = step
            add = round(min(add, room, remaining), 2)
            if add >= step:
                allocation[d["key"]] = round(allocation[d["key"]] + add, 2)
                remaining = round(remaining - add, 2)
                progressed = True
        if not progressed:
            break
    return {k: round(v, 2) for k, v in allocation.items()}


def generate_plan(
    exams,
    availability=None,
    timetable=None,
    mood="normal",
    subject_stats=None,
    today=None,
):
    """Build a day-by-day plan.

    exams: list of dicts {name, date, end_date (optional), revision_buffer, subjects: [...]}.
    availability: {weekday: hours}. timetable: list of slot dicts.
    subject_stats: {subject_name: {multiplier, weak_area}}.
    Returns {iso_date: [session, ...]} sorted by date.
    """
    availability = availability or {}
    timetable = timetable or []
    subject_stats = subject_stats or {}
    today = today or date.today()
    mood = (mood or "normal").lower()

    normalized = []
    for exam in exams:
        exam_date = _to_date(exam["date"])
        exam_end = _to_date(exam.get("end_date") or exam["date"])
        if exam_end < exam_date:
            exam_end = exam_date
        subjects = []
        for sub in exam.get("subjects", []):
            subjects.append({
                "name": sub["name"],
                "difficulty": int(sub.get("difficulty", 3)),
                "hours_per_day": float(sub.get("hours_per_day", 1.0)),
                "color": sub.get("color", "#c084fc"),
                "importance": float(sub.get("importance", 1.0) or 1.0),
                "prerequisites": list(sub.get("prerequisites") or []),
            })
        normalized.append({
            "name": exam["name"],
            "date": exam_date,
            "end_date": exam_end,
            "revision_buffer": int(exam.get("revision_buffer", 2)),
            "subjects": subjects,
            "ranks": _prerequisite_ranks(subjects),
        })

    if not normalized:
        return {}

    # Plan up to the day before the last exam day.
    last_date = max(e["end_date"] for e in normalized)
    plan = {}
    first_study_day = {}  # subject name -> date of first study session
    study_dates = {}  # subject name -> list of dates with a study session
    day_index = 0
    current = today

    while current < last_date:
        usable = free_hours_for_day(current, availability, timetable)
        mood_applied = current == today and mood != "normal"
        if mood_applied:
            usable = apply_mood(usable, mood)

        if usable >= MIN_SESSION_HOURS:
            demands = []
            meta = {}
            review_sessions = []

            for exam in normalized:
                days_left = (exam["end_date"] - current).days
                if days_left <= 0:
                    continue
                crash = is_crash_mode(days_left)
                # Revision during the exam days and during the buffer before the last day.
                in_revision = (
                    days_left <= exam["revision_buffer"] or current >= exam["date"]
                )

                for subject in exam["subjects"]:
                    key = f"{exam['name']}::{subject['name']}"
                    prereqs = [
                        p for p in subject["prerequisites"]
                        if p in {s["name"] for s in exam["subjects"]}
                    ]
                    ready = all(
                        p in first_study_day and first_study_day[p] < current
                        for p in prereqs
                    )
                    if not ready:
                        continue

                    stats = subject_stats.get(subject["name"], {})
                    weight = calculate_priority(
                        subject["difficulty"],
                        subject["importance"],
                        days_left,
                        float(stats.get("multiplier", 1.0) or 1.0),
                    )
                    cap = min(
                        MAX_HOURS_PER_SUBJECT_PER_DAY,
                        subject["hours_per_day"]
                        * (REVISION_HOURS_MULTIPLIER if in_revision else 1.0),
                    )
                    if crash:
                        weight *= CRASH_MODE_BOOST
                        cap = min(MAX_HOURS_PER_SUBJECT_PER_DAY, cap * CRASH_MODE_BOOST)

                    demands.append({"key": key, "weight": weight, "cap": cap})
                    meta[key] = {
                        "subject": subject["name"],
                        "exam": exam["name"],
                        "color": subject["color"],
                        "difficulty": subject["difficulty"],
                        "rank": exam["ranks"].get(subject["name"], 0),
                        "type": "revision" if in_revision else "study",
                        "crash_mode": crash,
                        "priority": round(weight, 3),
                        "review_interval": None,
                    }

            # Spaced repetition: review material learned 1, 3 or 7 days ago.
            for exam in normalized:
                if (exam["end_date"] - current).days <= 0:
                    continue
                for subject in exam["subjects"]:
                    name = subject["name"]
                    due = [
                        interval for interval in SPACED_REVIEW_INTERVALS
                        if (current - timedelta(days=interval)) in study_dates.get(name, [])
                    ]
                    if not due:
                        continue
                    key = f"review::{name}"
                    if key in meta:
                        continue
                    stats = subject_stats.get(name, {})
                    hours = REVIEW_WEAK_HOURS if stats.get("weak_area") else REVIEW_BASE_HOURS
                    demands.append({"key": key, "weight": 1000.0, "cap": hours})
                    meta[key] = {
                        "subject": name,
                        "exam": exam["name"],
                        "color": subject["color"],
                        "difficulty": subject["difficulty"],
                        "rank": exam["ranks"].get(name, 0),
                        "type": "revision",
                        "crash_mode": False,
                        "priority": 1000.0,
                        "review_interval": max(due),
                    }

            allocation = _allocate(usable, demands)
            sessions = []
            for key, hours in allocation.items():
                if hours < MIN_SESSION_HOURS:
                    continue
                info = meta[key]
                session = {
                    "subject": info["subject"],
                    "exam": info["exam"],
                    "hours": hours,
                    "type": info["type"],
                    "color": info["color"],
                    "priority": info["priority"],
                    "crash_mode": info["crash_mode"],
                    "mood": mood if mood_applied else "normal",
                    "rescheduled": False,
                    "review_interval": info["review_interval"],
                    "difficulty": info["difficulty"],
                    "rank": info["rank"],
                }
                sessions.append(session)
                if info["type"] == "study" and info["review_interval"] is None:
                    study_dates.setdefault(info["subject"], [])
                    if current not in study_dates[info["subject"]]:
                        study_dates[info["subject"]].append(current)
                    first_study_day.setdefault(info["subject"], current)

            # Prerequisites first, then harder subjects.
            sessions.sort(key=lambda s: (s["rank"], -s["difficulty"], -s["priority"]))
            if sessions:
                plan[current.isoformat()] = sessions

        current += timedelta(days=1)
        day_index += 1

    return dict(sorted(plan.items()))


def reschedule_missed(plan, missed_date, subject, missed_hours, availability=None, timetable=None):
    """Spread missed hours across later days for the same subject.

    Extra hours are added 0.25h at a time. A day never gets more than its
    free hours. Returns (updated_plan, rescheduled_hours, unplaced_hours).
    """
    availability = availability or {}
    timetable = timetable or []
    updated = {day: [dict(s) for s in sessions] for day, sessions in plan.items()}
    remaining = round(float(missed_hours) / MIN_SESSION_HOURS) * MIN_SESSION_HOURS
    placed = 0.0

    # Mark the missed sessions for transparency.
    for session in updated.get(missed_date, []):
        if session["subject"] == subject:
            session["missed"] = True

    for day_key in sorted(updated.keys()):
        if day_key <= missed_date or remaining < MIN_SESSION_HOURS:
            continue
        day = _to_date(day_key)
        day_capacity = hard_free_hours_for_day(day, availability, timetable)
        used = sum(s["hours"] for s in updated[day_key])
        room = math.floor((day_capacity - used) / MIN_SESSION_HOURS + 1e-9) * MIN_SESSION_HOURS
        if room < MIN_SESSION_HOURS:
            continue
        for session in updated[day_key]:
            if session["subject"] != subject:
                continue
            add = min(MIN_SESSION_HOURS, remaining, room, 0.5)
            if add < MIN_SESSION_HOURS:
                break
            session["hours"] = round(session["hours"] + add, 2)
            session["rescheduled"] = True
            remaining = round(remaining - add, 2)
            placed = round(placed + add, 2)
            room = round(room - add, 2)
            if remaining < MIN_SESSION_HOURS:
                break

    return updated, placed, max(0.0, round(remaining, 2))
