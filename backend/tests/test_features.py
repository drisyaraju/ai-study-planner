from datetime import date, datetime, timedelta, timezone

import pytest

import backend.services.email as email_service
from backend.app import create_app
from backend.config import Config, TestConfig
from backend.models import (
    CalendarTask, NotificationSetting, PasswordReset, PushSubscription, ReminderLog,
    ReminderSnooze, StudyGroup, User, db,
)
from backend.services.reminders import (
    _in_quiet_hours, _user_now, due_for_browser,
)


# ── 1. Time zones ────────────────────────────────────────

def test_timezone_saved_on_register_login_and_update(client, auth):
    res = client.post("/api/auth/register", json={
        "name": "Tz User", "email": "tz@example.com", "password": "secret123",
        "timezone": "Asia/Tokyo",
    })
    assert res.status_code == 201
    assert res.get_json()["user"]["timezone"] == "Asia/Tokyo"
    headers = {"Authorization": f"Bearer {res.get_json()['token']}"}
    updated = client.put("/api/auth/timezone", headers=headers, json={"timezone": "Europe/Paris"})
    assert updated.get_json()["user"]["timezone"] == "Europe/Paris"
    assert client.put("/api/auth/timezone", headers=headers, json={
        "timezone": "Not/AZone"
    }).status_code == 400


def test_reminders_use_user_timezone(client, auth):
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    user = User.query.filter_by(email="test@example.com").first()
    user.timezone = "Asia/Tokyo"
    # 2026-06-01 20:00 UTC is 2026-06-02 05:00 in Tokyo.
    client.post("/api/tasks", headers=auth, json={"title": "Tokyo task", "date": "2026-06-02"})
    db.session.commit()
    aware = datetime(2026, 6, 1, 20, 0, tzinfo=timezone.utc)
    local = _user_now(user, aware)
    assert local.hour == 5 and local.date() == date(2026, 6, 2)
    due = due_for_browser(user, aware)
    assert any("Tokyo task" in item["title"] for item in due)


def test_quiet_hours_window_handles_midnight():
    assert _in_quiet_hours({"quiet_start": "22:00", "quiet_end": "07:00"}, datetime(2026, 1, 1, 23, 30))
    assert _in_quiet_hours({"quiet_start": "22:00", "quiet_end": "07:00"}, datetime(2026, 1, 1, 6, 0))
    assert not _in_quiet_hours({"quiet_start": "22:00", "quiet_end": "07:00"}, datetime(2026, 1, 1, 12, 0))
    assert not _in_quiet_hours({"quiet_start": "", "quiet_end": ""}, datetime(2026, 1, 1, 12, 0))


def test_quiet_hours_suppress_browser_reminders(client, auth):
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Quiet task", "date": date.today().isoformat()})
    now = datetime.now()
    start = (now - timedelta(minutes=30)).strftime("%H:%M")
    end = (now + timedelta(minutes=30)).strftime("%H:%M")
    res = client.put("/api/reminders/settings", headers=auth, json={
        "quiet_start": start, "quiet_end": end,
    })
    assert res.status_code == 200
    assert res.get_json()["settings"]["quiet_start"] == start
    assert client.get("/api/reminders/due", headers=auth).get_json()["reminders"] == []
    # Only one quiet time is rejected.
    client.put("/api/reminders/settings", headers=auth, json={"quiet_start": "", "quiet_end": ""})
    assert client.put("/api/reminders/settings", headers=auth, json={"quiet_start": "22:00"}).status_code == 400


# ── 2. Deployment checks ─────────────────────────────────

def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.get_json()["status"] == "ok"


def test_production_refuses_default_secret():
    class ProdConfig(TestConfig):
        APP_ENV = "production"
        SECRET_KEY = Config.DEFAULT_SECRET_KEY

    with pytest.raises(RuntimeError):
        create_app(ProdConfig)


# ── 3. Account recovery ──────────────────────────────────

def test_forgot_and_reset_password(client, auth, app, monkeypatch):
    sent = []

    def fake_post(url, payload, api_key, timeout=10):
        sent.append(payload)
        return {"id": "mail_1"}

    monkeypatch.setattr(email_service, "_post_json", fake_post)
    app.config["RESEND_API_KEY"] = ""

    # Email not configured: clear error, no account leak.
    assert client.post("/api/auth/forgot-password", json={"email": "test@example.com"}).status_code == 400

    app.config["RESEND_API_KEY"] = "test-key"
    # Unknown email still answers success and sends nothing.
    res = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert res.status_code == 200
    assert len(sent) == 0

    res = client.post("/api/auth/forgot-password", json={"email": "test@example.com"})
    assert res.status_code == 200
    assert len(sent) == 1
    assert "reset" in sent[0]["subject"].lower()
    assert len(PasswordReset.query.all()) == 1

    # Recover the token from the email link in the text body.
    body = sent[0]["text"]
    link = [part for part in body.split() if "?reset=" in part][0]
    token = link.split("?reset=")[1]

    bad = client.post("/api/auth/reset-password", json={"token": "wrong", "password": "newsecret"})
    assert bad.status_code == 400
    short = client.post("/api/auth/reset-password", json={"token": token, "password": "123"})
    assert short.status_code == 400

    ok = client.post("/api/auth/reset-password", json={"token": token, "password": "newsecret"})
    assert ok.status_code == 200, ok.get_json()
    # Old password fails, new password works.
    assert client.post("/api/auth/login", json={
        "email": "test@example.com", "password": "secret123"
    }).status_code == 401
    assert client.post("/api/auth/login", json={
        "email": "test@example.com", "password": "newsecret"
    }).status_code == 200
    # The same link cannot be used twice.
    assert client.post("/api/auth/reset-password", json={
        "token": token, "password": "another1"
    }).status_code == 400


# ── 4. Repeating tasks ───────────────────────────────────

def test_repeating_task_creates_next_copy(client, auth):
    today = date.today()
    created = client.post("/api/tasks", headers=auth, json={
        "title": "Review notes", "date": today.isoformat(), "repeat": "daily",
        "repeat_until": (today + timedelta(days=1)).isoformat(),
    })
    assert created.status_code == 201
    task = created.get_json()["task"]
    assert task["repeat"] == "daily" and task["repeat_until"]

    assert client.post("/api/tasks", headers=auth, json={
        "title": "Bad repeat", "date": today.isoformat(), "repeat": "monthly",
    }).status_code == 400
    assert client.post("/api/tasks", headers=auth, json={
        "title": "Bad until", "date": today.isoformat(), "repeat": "daily",
        "repeat_until": (today - timedelta(days=1)).isoformat(),
    }).status_code == 400

    done = client.put(f"/api/tasks/{task['id']}", headers=auth, json={"completed": True})
    assert done.status_code == 200
    tasks = client.get("/api/tasks", headers=auth).get_json()["tasks"]
    copies = [t for t in tasks if t["title"] == "Review notes"]
    assert len(copies) == 2
    next_task = [t for t in copies if not t["completed"]][0]
    assert next_task["date"] == (today + timedelta(days=1)).isoformat()

    # Completing the last allowed copy creates nothing more.
    client.put(f"/api/tasks/{next_task['id']}", headers=auth, json={"completed": True})
    tasks = client.get("/api/tasks", headers=auth).get_json()["tasks"]
    assert len([t for t in tasks if t["title"] == "Review notes"]) == 2


# ── 5. Reminder snooze and done ──────────────────────────

def test_snooze_hides_then_reshows_reminder(client, auth):
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Snooze task", "date": date.today().isoformat()})
    due = client.get("/api/reminders/due", headers=auth).get_json()["reminders"]
    assert len(due) == 1
    key = due[0]["key"]

    assert client.post("/api/reminders/snooze", headers=auth, json={"key": key, "minutes": 10}).status_code == 200
    assert client.get("/api/reminders/due", headers=auth).get_json()["reminders"] == []
    assert ReminderLog.query.filter_by(channel="browser", reminder_key=key).count() == 0

    # Make the snooze expire.
    row = ReminderSnooze.query.filter_by(reminder_key=key).first()
    row.until = datetime.utcnow() - timedelta(minutes=1)
    db.session.commit()
    again = client.get("/api/reminders/due", headers=auth).get_json()["reminders"]
    assert len(again) == 1 and again[0]["key"] == key


def test_done_action_completes_task(client, auth):
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    task = client.post("/api/tasks", headers=auth, json={
        "title": "Finish me", "date": date.today().isoformat(),
    }).get_json()["task"]
    res = client.post("/api/reminders/done", headers=auth, json={"key": f"task:{task['id']}:x:today"})
    assert res.status_code == 200
    row = db.session.get(CalendarTask, task["id"])
    assert row.completed is True
    assert client.get("/api/reminders/due", headers=auth).get_json()["reminders"] == []


# ── 6. Calendar feed (.ics) ──────────────────────────────

def test_calendar_ics_feed(client, auth):
    assert client.get("/api/calendar/link").status_code == 401
    today = date.today().isoformat()
    client.post("/api/tasks", headers=auth, json={
        "title": "Study, maths; hard", "date": today, "start_time": "09:00", "end_time": "10:00",
    })
    client.post("/api/exams", headers=auth, json={
        "name": "Finals", "date": (date.today() + timedelta(days=5)).isoformat(),
    })
    link = client.get("/api/calendar/link", headers=auth).get_json()
    assert link["path"].startswith("/calendar/ics?token=")

    res = client.get("/api" + link["path"])
    assert res.status_code == 200
    assert res.headers["Content-Type"].startswith("text/calendar")
    body = res.get_data(as_text=True)
    assert body.startswith("BEGIN:VCALENDAR") and "END:VCALENDAR" in body
    assert "Study\\, maths\\; hard" in body
    assert "Exam: Finals" in body
    assert f"DTSTART:{date.today().strftime('%Y%m%d')}T090000" in body
    assert "DTSTART;VALUE=DATE:" in body

    # Bad tokens must give 403, never a crash (500), even with odd characters.
    assert client.get("/api/calendar/ics?token=bad.token").status_code == 403
    assert client.get("/api/calendar/ics?token=1.%C3%A9").status_code == 403
    assert client.get("/api/calendar/ics?token=%C2%B2.abc").status_code == 403
    assert client.get("/api/calendar/ics").status_code == 403


# ── 7. Study groups ──────────────────────────────────────

def test_study_groups_flow(client, auth):
    assert client.get("/api/groups").status_code == 401
    created = client.post("/api/groups", headers=auth, json={
        "name": "Math warriors", "weekly_goal_hours": 12,
    })
    assert created.status_code == 201, created.get_json()
    group = created.get_json()["group"]
    code = group["invite_code"]
    assert group["is_owner"] is True and len(group["members"]) == 1

    other = client.post("/api/auth/register", json={
        "name": "Other Student", "email": "other@example.com", "password": "secret123",
    }).get_json()
    other_auth = {"Authorization": f"Bearer {other['token']}"}
    assert client.post("/api/groups/join", headers=other_auth, json={"invite_code": "NOPE"}).status_code == 404
    joined = client.post("/api/groups/join", headers=other_auth, json={"invite_code": code.lower()})
    assert joined.status_code == 200
    assert len(joined.get_json()["group"]["members"]) == 2
    # Joining twice does not add a duplicate member.
    client.post("/api/groups/join", headers=other_auth, json={"invite_code": code})
    assert len(client.get("/api/groups", headers=auth).get_json()["groups"][0]["members"]) == 2

    # A member who is not the owner cannot delete; the owner cannot be left out.
    assert client.delete(f"/api/groups/{group['id']}", headers=other_auth).status_code == 403
    assert client.post(f"/api/groups/{group['id']}/leave", headers=other_auth).status_code == 200
    assert len(client.get("/api/groups", headers=auth).get_json()["groups"][0]["members"]) == 1

    # The owner leaving removes the group.
    assert client.post(f"/api/groups/{group['id']}/leave", headers=auth).status_code == 200
    assert StudyGroup.query.count() == 0


# ── 8. Push device management ────────────────────────────

def test_push_device_list_and_remove(client, auth):
    sub_one = {
        "endpoint": "https://push.example.com/one",
        "keys": {"p256dh": "p1", "auth": "a1"},
    }
    sub_two = {
        "endpoint": "https://push.example.com/two",
        "keys": {"p256dh": "p2", "auth": "a2"},
    }
    client.post("/api/push/subscribe", headers=auth, json=sub_one)
    client.post("/api/push/subscribe", headers=auth, json=sub_two)
    listed = client.get("/api/push/subscriptions", headers=auth).get_json()["subscriptions"]
    assert len(listed) == 2

    other = client.post("/api/auth/register", json={
        "name": "Other", "email": "other@example.com", "password": "secret123",
    }).get_json()
    other_auth = {"Authorization": f"Bearer {other['token']}"}
    # Another user cannot remove this user's device.
    assert client.delete(f"/api/push/subscriptions/{listed[0]['id']}", headers=other_auth).status_code == 404
    assert client.delete(f"/api/push/subscriptions/{listed[0]['id']}", headers=auth).status_code == 200
    assert PushSubscription.query.count() == 1
