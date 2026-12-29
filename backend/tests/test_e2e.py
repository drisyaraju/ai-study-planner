"""One end-to-end API flow that touches every main feature."""

from datetime import date, timedelta


def test_full_student_journey(client):
    # Register and log in.
    reg = client.post("/api/auth/register", json={
        "name": "E2E Student", "email": "e2e@example.com", "password": "secret123",
        "timezone": "Asia/Kolkata",
    })
    assert reg.status_code == 201
    auth = {"Authorization": f"Bearer {reg.get_json()['token']}"}
    assert client.get("/api/auth/me", headers=auth).get_json()["user"]["timezone"] == "Asia/Kolkata"

    # Set up an exam, subjects and availability, then generate a plan.
    exam = client.post("/api/exams", headers=auth, json={
        "name": "Finals", "date": (date.today() + timedelta(days=10)).isoformat(),
        "subjects": [
            {"name": "Math", "difficulty": 4, "hours_per_day": 1.5},
            {"name": "Physics", "difficulty": 3, "hours_per_day": 1},
        ],
    })
    assert exam.status_code == 201
    assert client.put("/api/availability", headers=auth, json={
        "availability": {str(day): 3 for day in range(7)},
    }).status_code == 200
    plan = client.post("/api/plan/generate", headers=auth, json={"mood": "normal"})
    assert plan.status_code == 201 and plan.get_json()["plan"]
    assert client.get("/api/plan/current", headers=auth).get_json()["plan"]

    # Calendar task with a daily repeat.
    task = client.post("/api/tasks", headers=auth, json={
        "title": "Read notes", "date": date.today().isoformat(), "repeat": "daily",
        "start_time": "18:00", "end_time": "19:00",
    }).get_json()["task"]
    assert client.put(f"/api/tasks/{task['id']}", headers=auth, json={"completed": True}).status_code == 200

    # Project with a to-do.
    project = client.post("/api/projects", headers=auth, json={
        "name": "Lab report", "due_date": (date.today() + timedelta(days=3)).isoformat(),
    }).get_json()["project"]
    todo = client.post(f"/api/projects/{project['id']}/todos", headers=auth, json={
        "title": "Write method",
    }).get_json()["todo"]
    assert client.put(f"/api/projects/{project['id']}/todos/{todo['id']}", headers=auth, json={
        "completed": True,
    }).get_json()["project"]["done_todos"] == 1

    # Log a study session and read insights.
    session = client.post("/api/sessions", headers=auth, json={
        "subject": "Math", "exam": "Finals", "planned_hours": 2, "completed_hours": 2,
        "self_rating": 4, "topics_covered": "integration",
    })
    assert session.status_code == 201
    dashboard = client.get("/api/dashboard", headers=auth).get_json()["dashboard"]
    assert dashboard["total_sessions"] == 1
    assert client.get("/api/analytics", headers=auth).status_code == 200

    # Reminders can be turned on and read.
    assert client.put("/api/reminders/settings", headers=auth, json={
        "browser_enabled": True, "daily_time": "00:00",
    }).status_code == 200
    due = client.get("/api/reminders/due", headers=auth).get_json()["reminders"]
    assert isinstance(due, list)

    # Calendar feed works with the signed link.
    link = client.get("/api/calendar/link", headers=auth).get_json()
    assert client.get("/api" + link["path"]).status_code == 200

    # A study group works from start to finish.
    group = client.post("/api/groups", headers=auth, json={"name": "Study crew"}).get_json()["group"]
    assert group["members"][0]["week_hours"] >= 2.0
    assert client.post(f"/api/groups/{group['id']}/leave", headers=auth).status_code == 200

    # Logout removes the push subscription (the browser calls DELETE /api/push/subscribe).
    client.post("/api/push/subscribe", headers=auth, json={
        "endpoint": "https://push.example.com/e2e",
        "keys": {"p256dh": "p", "auth": "a"},
    })
    assert client.delete("/api/push/subscribe", headers=auth, json={
        "endpoint": "https://push.example.com/e2e",
    }).get_json()["removed"] == 1
