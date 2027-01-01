from datetime import date, timedelta

from backend.services import scheduler


def _exams(days=10, subjects=None):
    return [{
        "name": "Finals",
        "date": date.today() + timedelta(days=days),
        "revision_buffer": 2,
        "subjects": subjects or [
            {"name": "Math", "difficulty": 5, "hours_per_day": 2, "color": "#c084fc"},
            {"name": "Stats", "difficulty": 4, "hours_per_day": 2, "color": "#f472b6"},
            {"name": "Python", "difficulty": 3, "hours_per_day": 2, "color": "#34d399"},
        ],
    }]


def test_daily_total_never_exceeds_realistic_hours():
    plan = scheduler.generate_plan(
        _exams(), availability={d: 3.0 for d in range(7)}, mood="normal"
    )
    assert plan
    usable = 3.0 * scheduler.REST_RATIO
    for day, sessions in plan.items():
        total = sum(s["hours"] for s in sessions)
        assert total <= usable + 0.001, (day, total)
        for session in sessions:
            assert session["hours"] <= scheduler.MAX_HOURS_PER_SUBJECT_PER_DAY


def test_timetable_blocks_college_hours():
    plan = scheduler.generate_plan(
        _exams(),
        availability={d: 4.0 for d in range(7)},
        timetable=[{"weekday": d, "start_time": "09:00", "end_time": "15:00"} for d in range(7)],
    )
    # 4h available - 6h college = 0 free hours, so no plan.
    assert plan == {}


def test_timetable_reduces_day_hours():
    plan = scheduler.generate_plan(
        _exams(),
        availability={d: 6.0 for d in range(7)},
        timetable=[{"weekday": 2, "start_time": "09:00", "end_time": "11:00"}],
    )
    for day, sessions in plan.items():
        total = sum(s["hours"] for s in sessions)
        if date.fromisoformat(day).weekday() == 2:
            assert total <= 4.0 * scheduler.REST_RATIO + 0.001
        else:
            assert total <= 6.0 * scheduler.REST_RATIO + 0.001


def test_mood_changes_only_today():
    availability = {d: 4.0 for d in range(7)}
    normal = scheduler.generate_plan(_exams(), availability=availability, mood="normal")
    tired = scheduler.generate_plan(_exams(), availability=availability, mood="tired")
    today_key = date.today().isoformat()
    tomorrow = (date.today() + timedelta(days=1)).isoformat()

    normal_today = sum(s["hours"] for s in normal[today_key])
    tired_today = sum(s["hours"] for s in tired[today_key])
    assert tired_today < normal_today
    assert sum(s["hours"] for s in normal[tomorrow]) == sum(s["hours"] for s in tired[tomorrow])
    assert all(s["mood"] == "tired" for s in tired[today_key])


def test_spaced_revision_days():
    plan = scheduler.generate_plan(
        [{
            "name": "Finals",
            "date": date.today() + timedelta(days=12),
            "revision_buffer": 0,
            "subjects": [{"name": "Math", "difficulty": 5, "hours_per_day": 2}],
        }],
        availability={d: 4.0 for d in range(7)},
    )
    revision_days = {
        day for day, sessions in plan.items()
        for s in sessions if s["subject"] == "Math" and s["type"] == "revision"
    }
    for offset in scheduler.SPACED_REVIEW_INTERVALS:
        day = (date.today() + timedelta(days=offset)).isoformat()
        assert day in revision_days, day


def test_prerequisite_starts_first():
    plan = scheduler.generate_plan(
        [{
            "name": "Finals",
            "date": date.today() + timedelta(days=8),
            "revision_buffer": 0,
            "subjects": [
                {"name": "Math", "difficulty": 3, "hours_per_day": 1},
                {"name": "ML", "difficulty": 5, "hours_per_day": 1, "prerequisites": ["Math"]},
            ],
        }],
        availability={d: 4.0 for d in range(7)},
    )
    first = {}
    for day, sessions in plan.items():
        for s in sessions:
            first.setdefault(s["subject"], day)
    assert first["Math"] < first["ML"]


def test_crash_mode_and_higher_priority_for_near_exam():
    plan = scheduler.generate_plan(
        [
            {"name": "Near", "date": date.today() + timedelta(days=2),
             "revision_buffer": 1,
             "subjects": [{"name": "Easy", "difficulty": 2, "hours_per_day": 2}]},
            {"name": "Far", "date": date.today() + timedelta(days=30),
             "revision_buffer": 1,
             "subjects": [{"name": "Hard", "difficulty": 5, "hours_per_day": 2}]},
        ],
        availability={d: 3.0 for d in range(7)},
    )
    checked = 0
    for sessions in plan.values():
        near = [s for s in sessions if s["exam"] == "Near" and s["review_interval"] is None]
        if not near:
            continue
        far = [s for s in sessions if s["exam"] == "Far"]
        assert all(s["crash_mode"] for s in near)
        # Urgency gives the near exam more hours than the hard but distant one.
        assert sum(s["hours"] for s in near) > sum(s["hours"] for s in far)
        checked += 1
    assert checked >= 2


def test_exam_date_range_plans_until_last_day():
    today = date.today()
    first = today + timedelta(days=10)
    last = today + timedelta(days=20)
    plan = scheduler.generate_plan(
        [{
            "name": "Finals", "date": first, "end_date": last,
            "revision_buffer": 2,
            "subjects": [
                {"name": "Math", "difficulty": 5, "hours_per_day": 2, "color": "#c084fc"},
                {"name": "Stats", "difficulty": 4, "hours_per_day": 2, "color": "#f472b6"},
            ],
        }],
        availability={d: 3.0 for d in range(7)},
    )
    assert plan
    # The plan starts today and stops on the day before the last exam day.
    assert min(plan) == today.isoformat()
    assert max(plan) == (last - timedelta(days=1)).isoformat()
    # Days inside the exam window are revision days, not new study.
    window = [day for day in plan if first.isoformat() <= day < last.isoformat()]
    assert window
    for day in window:
        for session in plan[day]:
            assert session["type"] == "revision"
    # New study happens before the first exam day.
    before = [s for day, sessions in plan.items() if day < first.isoformat()
              for s in sessions if s["review_interval"] is None]
    assert before and all(s["type"] == "study" for s in before)


def test_reschedule_spreads_missed_hours():
    plan = scheduler.generate_plan(
        _exams(), availability={d: 3.0 for d in range(7)}
    )
    today_key = date.today().isoformat()
    updated, placed, unplaced = scheduler.reschedule_missed(
        plan, today_key, "Python", 0.5, availability={d: 3.0 for d in range(7)}
    )
    assert placed + unplaced == 0.5
    assert any(s.get("rescheduled") for day, sessions in updated.items()
               if day > today_key for s in sessions if s["subject"] == "Python")
