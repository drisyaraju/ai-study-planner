from datetime import date

import backend.services.push as push_service
from backend.models import NotificationSetting, PushSubscription, ReminderLog, User, db
from backend.services.reminders import run_reminder_delivery

SUB = {
    "endpoint": "https://push.example.com/send/abc123",
    "keys": {"p256dh": "p256dh-key", "auth": "auth-key"},
}


def _enable_push(app):
    app.config["VAPID_PUBLIC_KEY"] = "test-public-key"
    app.config["VAPID_PRIVATE_KEY"] = "test-private-key"
    app.config["VAPID_SUBJECT"] = "mailto:test@example.com"


class FakeResponse:
    def __init__(self, status_code):
        self.status_code = status_code


class FakePushError(Exception):
    def __init__(self, status_code):
        super().__init__(f"push failed {status_code}")
        self.response = FakeResponse(status_code)


def test_push_config_key_and_auth(client, auth, app):
    app.config["VAPID_PUBLIC_KEY"] = ""
    app.config["VAPID_PRIVATE_KEY"] = ""
    assert client.get("/api/push/public-key").status_code == 401
    assert client.post("/api/push/subscribe", json=SUB).status_code == 401

    body = client.get("/api/push/public-key", headers=auth).get_json()
    assert body == {"configured": False, "public_key": ""}
    assert client.get("/api/reminders/settings", headers=auth).get_json()["push_configured"] is False

    _enable_push(app)
    body = client.get("/api/push/public-key", headers=auth).get_json()
    assert body == {"configured": True, "public_key": "test-public-key"}
    assert client.get("/api/reminders/settings", headers=auth).get_json()["push_configured"] is True


def test_push_subscribe_upsert_delete_and_privacy(client, auth, app):
    assert client.post("/api/push/subscribe", headers=auth, json={}).status_code == 400
    assert client.post("/api/push/subscribe", headers=auth, json={
        "endpoint": "ftp://bad", "keys": SUB["keys"],
    }).status_code == 400
    assert client.post("/api/push/subscribe", headers=auth, json={
        "endpoint": "https://push.example.com/send/abc123", "keys": {"p256dh": "x"},
    }).status_code == 400

    res = client.post("/api/push/subscribe", headers=auth, json={"subscription": SUB})
    assert res.status_code == 200 and res.get_json()["subscriptions"] == 1
    assert PushSubscription.query.count() == 1

    # Same endpoint and user again: updates keys, does not add a row.
    updated = dict(SUB, keys={"p256dh": "new-key", "auth": "new-auth"})
    res = client.post("/api/push/subscribe", headers=auth, json=updated)
    assert res.get_json()["subscriptions"] == 1
    sub = PushSubscription.query.one()
    assert sub.p256dh == "new-key" and sub.auth == "new-auth"

    # Another user on the same browser takes over the endpoint.
    other = client.post("/api/auth/register", json={
        "name": "Other", "email": "other@example.com", "password": "secret123",
    }).get_json()
    other_auth = {"Authorization": f"Bearer {other['token']}"}
    res = client.post("/api/push/subscribe", headers=other_auth, json=SUB)
    assert res.get_json()["subscriptions"] == 1
    assert PushSubscription.query.count() == 1
    owner = User.query.filter_by(email="other@example.com").first()
    assert PushSubscription.query.one().user_id == owner.id

    # The first user cannot delete the other user's subscription.
    res = client.delete("/api/push/subscribe", headers=auth, json={"endpoint": SUB["endpoint"]})
    assert res.status_code == 200 and res.get_json()["removed"] == 0
    assert PushSubscription.query.count() == 1

    res = client.delete("/api/push/subscribe", headers=other_auth, json={"endpoint": SUB["endpoint"]})
    assert res.get_json()["removed"] == 1
    assert PushSubscription.query.count() == 0
    assert client.delete("/api/push/subscribe", headers=other_auth, json={}).status_code == 400


def test_push_reminders_send_once_and_polling_does_not_repeat(client, auth, app, monkeypatch):
    _enable_push(app)
    sent = []

    def fake_send(subscription_info, payload, private_key, subject):
        sent.append({"info": subscription_info, "payload": payload, "subject": subject})
        return FakeResponse(201)

    monkeypatch.setattr(push_service, "_send", fake_send)

    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Push task", "date": date.today().isoformat()})
    res = client.post("/api/push/subscribe", headers=auth, json=SUB)
    assert res.status_code == 200

    result = run_reminder_delivery()
    assert result["push"] == {"configured": True, "sent": 1, "failed": 0, "removed": 0}
    assert result["email"]["configured"] is False
    assert len(sent) == 1
    payload = sent[0]["payload"]
    assert "Push task" in payload["title"] and payload["body"] and payload["tag"] and payload["url"] == "/"
    assert sent[0]["info"] == {
        "endpoint": SUB["endpoint"], "keys": {"p256dh": "p256dh-key", "auth": "auth-key"},
    }
    assert sent[0]["subject"] == "mailto:test@example.com"

    # The push worker does not send the same reminder again.
    result = run_reminder_delivery()
    assert result["push"]["sent"] == 0 and len(sent) == 1

    # The open app polling also stays quiet for an already pushed reminder.
    assert client.get("/api/reminders/due", headers=auth).get_json()["reminders"] == []
    assert ReminderLog.query.filter_by(channel="browser").count() == 1


def test_push_worker_skips_reminders_already_polled_in_app(client, auth, app, monkeypatch):
    _enable_push(app)
    sent = []
    monkeypatch.setattr(push_service, "_send", lambda *a, **k: sent.append(a) or FakeResponse(201))

    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Open tab task", "date": date.today().isoformat()})
    client.post("/api/push/subscribe", headers=auth, json=SUB)

    due = client.get("/api/reminders/due", headers=auth).get_json()["reminders"]
    assert len(due) == 1 and "Open tab task" in due[0]["title"]

    result = run_reminder_delivery()
    assert result["push"]["sent"] == 0 and sent == []


def test_push_expired_subscription_is_removed(client, auth, app, monkeypatch):
    _enable_push(app)

    def gone(*args, **kwargs):
        raise FakePushError(410)

    monkeypatch.setattr(push_service, "_send", gone)
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Expired task", "date": date.today().isoformat()})
    client.post("/api/push/subscribe", headers=auth, json=SUB)

    result = run_reminder_delivery()
    assert result["push"] == {"configured": True, "sent": 0, "failed": 0, "removed": 1}
    assert PushSubscription.query.count() == 0
    # The reminder was not marked as sent, so the open app still shows it.
    due = client.get("/api/reminders/due", headers=auth).get_json()["reminders"]
    assert len(due) == 1


def test_push_worker_errors_do_not_mark_sent(client, auth, app, monkeypatch):
    _enable_push(app)

    def boom(*args, **kwargs):
        raise FakePushError(500)

    monkeypatch.setattr(push_service, "_send", boom)
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    client.post("/api/tasks", headers=auth, json={"title": "Retry task", "date": date.today().isoformat()})
    client.post("/api/push/subscribe", headers=auth, json=SUB)

    result = run_reminder_delivery()
    assert result["push"] == {"configured": True, "sent": 0, "failed": 0, "removed": 1}
    assert PushSubscription.query.count() == 0
    assert ReminderLog.query.count() == 0


def test_push_off_by_setting_or_not_configured(client, auth, app, monkeypatch):
    sent = []
    monkeypatch.setattr(push_service, "_send", lambda *a, **k: sent.append(a) or FakeResponse(201))
    client.post("/api/tasks", headers=auth, json={"title": "Quiet task", "date": date.today().isoformat()})
    client.post("/api/push/subscribe", headers=auth, json=SUB)

    # Browser reminders are off by default.
    _enable_push(app)
    assert run_reminder_delivery()["push"]["sent"] == 0

    # Browser reminders on, but VAPID keys are missing on the server.
    client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    })
    app.config["VAPID_PRIVATE_KEY"] = ""
    result = run_reminder_delivery()
    assert result["push"]["configured"] is False and sent == []
    assert NotificationSetting.query.count() == 1


def test_test_push_route(client, auth, app, monkeypatch):
    assert client.post("/api/push/test").status_code == 401
    app.config["VAPID_PUBLIC_KEY"] = ""
    app.config["VAPID_PRIVATE_KEY"] = ""
    assert client.post("/api/push/test", headers=auth).status_code == 400

    _enable_push(app)
    res = client.post("/api/push/test", headers=auth)
    assert res.status_code == 400 and "not subscribed" in res.get_json()["error"]

    sent = []

    def fake_send(subscription_info, payload, private_key, subject):
        sent.append(payload)
        return FakeResponse(201)

    monkeypatch.setattr(push_service, "_send", fake_send)
    client.post("/api/push/subscribe", headers=auth, json=SUB)
    res = client.post("/api/push/test", headers=auth)
    assert res.status_code == 200
    body = res.get_json()
    assert body["sent"] == 1 and "Test notification sent" in body["message"]
    assert len(sent) == 1 and "test" in sent[0]["title"].lower()

    # Expired subscription on test: removed and reported, not a crash.
    def gone(*args, **kwargs):
        raise FakePushError(410)

    monkeypatch.setattr(push_service, "_send", gone)
    res = client.post("/api/push/test", headers=auth)
    assert res.status_code == 502
    assert PushSubscription.query.count() == 0
