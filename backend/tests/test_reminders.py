from datetime import date, datetime, timedelta

import backend.services.email as email_service
from backend.models import Plan, User, db
from backend.services.reminders import run_email_reminders


def _future_date(days=1):
    return (date.today() + timedelta(days=days)).isoformat()


def test_reminder_settings_defaults_update_and_auth(client, auth):
    assert client.get("/api/reminders/settings").status_code == 401

    res = client.get("/api/reminders/settings", headers=auth)
    assert res.status_code == 200
    body = res.get_json()
    assert body["settings"] == {
        "email_enabled": False, "browser_enabled": False,
        "lead_minutes": 15, "daily_time": "08:00",
        "quiet_start": "", "quiet_end": "",
    }
    assert body["email_address"] == "test@example.com"
    assert body["email_configured"] is False

    updated = client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "email_enabled": True,
        "lead_minutes": 30, "daily_time": "7:45",
    })
    assert updated.status_code == 200
    settings = updated.get_json()["settings"]
    assert settings == {
        "email_enabled": True, "browser_enabled": True,
        "lead_minutes": 30, "daily_time": "07:45",
        "quiet_start": "", "quiet_end": "",
    }

    assert client.put("/api/reminders/settings", headers=auth, json={"lead_minutes": 999}).status_code == 400
    assert client.put("/api/reminders/settings", headers=auth, json={"daily_time": "25:00"}).status_code == 400
    assert client.put("/api/reminders/settings", headers=auth, json={"browser_enabled": "yes"}).status_code == 400


def test_browser_reminders_once_and_private(client, auth, app):
    today = date.today()
    now = datetime.now()
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "lead_minutes": 15, "daily_time": "00:00",
    })

    # Untimed task due today
    client.post("/api/tasks", headers=auth, json={"title": "Read chapter 4", "date": today.isoformat()})
    # Timed task that starts in 5 minutes (skip the timed check right before midnight)
    start_at = now + timedelta(minutes=5)
    if start_at.date() == today:
        end_at = start_at + timedelta(hours=1)
        end_time = end_at.strftime("%H:%M") if end_at.date() == today else "23:59"
        client.post("/api/tasks", headers=auth, json={
            "title": "Timed task", "date": today.isoformat(),
            "start_time": start_at.strftime("%H:%M"), "end_time": end_time,
        })
    # Project due today with a to-do due today
    project = client.post("/api/projects", headers=auth, json={
        "name": "Portfolio", "status": "active", "due_date": today.isoformat(),
    }).get_json()["project"]
    client.post(f"/api/projects/{project['id']}/todos", headers=auth, json={
        "title": "Design home page", "due_date": today.isoformat(),
    })
    # Exam tomorrow
    client.post("/api/exams", headers=auth, json={
        "name": "Finals", "date": _future_date(1),
        "subjects": [{"name": "Math", "difficulty": 4, "hours_per_day": 1}],
    })
    # Active plan for today with one study and one revision session
    user = User.query.filter_by(email="test@example.com").first()
    db.session.add(Plan(user_id=user.id, mood="normal", is_active=True, data={
        today.isoformat(): [
            {"subject": "Math", "exam": "Finals", "hours": 1.0, "type": "study", "color": "#c084fc", "review_interval": None},
            {"subject": "Math", "exam": "Finals", "hours": 0.5, "type": "revision", "color": "#c084fc", "review_interval": 3},
        ],
    }))
    db.session.commit()

    res = client.get("/api/reminders/due", headers=auth)
    assert res.status_code == 200
    reminders = res.get_json()["reminders"]
    kinds = {r["kind"] for r in reminders}
    titles = [r["title"] for r in reminders]
    assert "task" in kinds and "todo" in kinds and "project" in kinds
    assert "plan" in kinds and "revision" in kinds and "exam" in kinds
    assert any("Read chapter 4" in t for t in titles)
    assert any("Design home page" in t for t in titles)
    assert any("Portfolio" in t for t in titles)
    assert any("Today's study plan" in t for t in titles)
    assert any("Revision review today: Math" in t for t in titles)
    assert any("Exam tomorrow: Finals" in t for t in titles)
    assert all(r["key"] and r["body"] for r in reminders)

    # The same reminders are not delivered again
    again = client.get("/api/reminders/due", headers=auth).get_json()
    assert again["reminders"] == [] and again["count"] == 0

    # Another user does not see these reminders or settings
    other = client.post("/api/auth/register", json={
        "name": "Other", "email": "other@example.com", "password": "secret123",
    })
    other_auth = {"Authorization": f"Bearer {other.get_json()['token']}"}
    assert client.get("/api/reminders/due", headers=other_auth).get_json()["reminders"] == []
    assert client.get("/api/reminders/settings", headers=other_auth).get_json()["settings"]["browser_enabled"] is False


def test_browser_reminders_are_off_by_default(client, auth):
    client.post("/api/tasks", headers=auth, json={"title": "Read chapter 4", "date": date.today().isoformat()})
    assert client.get("/api/reminders/due", headers=auth).get_json()["reminders"] == []


def test_email_reminders_send_once_and_test_route(client, auth, app, monkeypatch):
    today = date.today().isoformat()
    client.put("/api/reminders/settings", headers=auth, json={
        "email_enabled": True, "browser_enabled": False, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Email task", "date": today})

    app.config["RESEND_API_KEY"] = ""
    assert run_email_reminders()["configured"] is False
    assert client.post("/api/reminders/test-email", headers=auth).status_code == 400

    sent = []

    def fake_post(url, payload, api_key, timeout=10):
        sent.append({"url": url, "payload": payload, "key": api_key})
        return {"id": "email_1"}

    monkeypatch.setattr(email_service, "_post_json", fake_post)
    app.config["RESEND_API_KEY"] = "test-key"

    result = run_email_reminders()
    assert result == {"configured": True, "sent": 1, "failed": 0}
    assert len(sent) == 1
    assert sent[0]["url"] == "https://api.resend.com/emails"
    assert sent[0]["key"] == "test-key"
    assert sent[0]["payload"]["to"] == ["test@example.com"]
    assert "Email task" in sent[0]["payload"]["text"]
    assert "Email task" in sent[0]["payload"]["html"]

    # Second run does not send the same reminder again
    assert run_email_reminders() == {"configured": True, "sent": 0, "failed": 0}
    assert len(sent) == 1

    # Test email route sends right away
    test_res = client.post("/api/reminders/test-email", headers=auth)
    assert test_res.status_code == 200, test_res.get_json()
    assert test_res.get_json()["success"] is True
    assert len(sent) == 2
    assert sent[1]["payload"]["subject"] == "AdaptiveStudy test email"


def test_email_failure_does_not_mark_reminder_sent(client, auth, app, monkeypatch):
    client.put("/api/reminders/settings", headers=auth, json={
        "email_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Retry task", "date": date.today().isoformat()})
    app.config["RESEND_API_KEY"] = "test-key"

    calls = {"count": 0}

    def failing_post(url, payload, api_key, timeout=10):
        calls["count"] += 1
        raise email_service.EmailSendError("service down")

    monkeypatch.setattr(email_service, "_post_json", failing_post)
    result = run_email_reminders()
    assert result == {"configured": True, "sent": 0, "failed": 1}
    assert calls["count"] == 1

    # Not marked as sent, so the next run tries again
    def ok_post(url, payload, api_key, timeout=10):
        calls["count"] += 1
        return {"id": "email_2"}

    monkeypatch.setattr(email_service, "_post_json", ok_post)
    assert run_email_reminders() == {"configured": True, "sent": 1, "failed": 0}
    assert calls["count"] == 2
