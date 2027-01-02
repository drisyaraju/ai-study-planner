from datetime import date, timedelta


def _create_exam(client, auth, days=10):
    return client.post("/api/exams", headers=auth, json={
        "name": "Finals",
        "date": (date.today() + timedelta(days=days)).isoformat(),
        "revision_buffer": 2,
        "subjects": [
            {"name": "Math", "difficulty": 5, "hours_per_day": 2, "color": "#c084fc"},
            {"name": "Python", "difficulty": 3, "hours_per_day": 2, "color": "#34d399"},
        ],
    })


def test_register_login_and_auth_required(client, auth):
    assert client.get("/api/exams").status_code == 401
    login = client.post("/api/auth/login", json={"email": "test@example.com", "password": "secret123"})
    assert login.status_code == 200
    assert login.get_json()["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {login.get_json()['token']}"})
    assert me.get_json()["user"]["email"] == "test@example.com"
    bad = client.post("/api/auth/login", json={"email": "test@example.com", "password": "wrong"})
    assert bad.status_code == 401


def test_duplicate_email_rejected(client, auth):
    response = client.post("/api/auth/register", json={
        "name": "Again", "email": "test@example.com", "password": "secret123"
    })
    assert response.status_code == 409


def test_exam_validation(client, auth):
    bad_date = client.post("/api/exams", headers=auth, json={"name": "X", "date": "not-a-date"})
    assert bad_date.status_code == 400
    past = client.post("/api/exams", headers=auth, json={
        "name": "X", "date": (date.today() - timedelta(days=1)).isoformat()
    })
    assert past.status_code == 400
    bad_difficulty = client.post("/api/exams", headers=auth, json={
        "name": "X",
        "date": (date.today() + timedelta(days=3)).isoformat(),
        "subjects": [{"name": "Math", "difficulty": 9}],
    })
    assert bad_difficulty.status_code == 400


def test_exam_date_range(client, auth):
    start = date.today() + timedelta(days=5)
    end = date.today() + timedelta(days=12)
    created = client.post("/api/exams", headers=auth, json={
        "name": "Finals", "date": start.isoformat(), "end_date": end.isoformat(),
        "subjects": [{"name": "Math"}],
    })
    assert created.status_code == 201
    exam = created.get_json()["exam"]
    assert exam["date"] == start.isoformat()
    assert exam["end_date"] == end.isoformat()

    # No end_date: the exam lasts one day.
    one_day = client.post("/api/exams", headers=auth, json={
        "name": "Quiz", "date": start.isoformat(),
    })
    assert one_day.get_json()["exam"]["end_date"] == start.isoformat()

    # End before start is rejected.
    assert client.post("/api/exams", headers=auth, json={
        "name": "Bad", "date": start.isoformat(),
        "end_date": (start - timedelta(days=1)).isoformat(),
    }).status_code == 400

    exam_id = exam["id"]
    longer = end + timedelta(days=3)
    updated = client.put(f"/api/exams/{exam_id}", headers=auth, json={"end_date": longer.isoformat()})
    assert updated.get_json()["exam"]["end_date"] == longer.isoformat()
    assert client.put(f"/api/exams/{exam_id}", headers=auth, json={
        "end_date": (start - timedelta(days=1)).isoformat(),
    }).status_code == 400

    # Moving the start past the end date makes it a one-day exam.
    later = start + timedelta(days=20)
    moved = client.put(f"/api/exams/{exam_id}", headers=auth, json={"date": later.isoformat()})
    assert moved.get_json()["exam"]["date"] == later.isoformat()
    assert moved.get_json()["exam"]["end_date"] == later.isoformat()


def test_exam_crud_and_plan_generation(client, auth):
    created = _create_exam(client, auth)
    assert created.status_code == 201
    exam_id = created.get_json()["exam"]["id"]
    assert len(client.get("/api/exams", headers=auth).get_json()["exams"]) == 1

    updated = client.put(f"/api/exams/{exam_id}", headers=auth, json={
        "name": "Finals 2", "revision_buffer": 3
    })
    assert updated.get_json()["exam"]["name"] == "Finals 2"

    # Availability and timetable
    assert client.put("/api/availability", headers=auth, json={
        "availability": {str(d): 3 for d in range(7)}
    }).status_code == 200
    slot = client.post("/api/timetable", headers=auth, json={
        "weekday": 0, "start_time": "09:00", "end_time": "12:00", "label": "College"
    })
    assert slot.status_code == 201
    assert client.post("/api/timetable", headers=auth, json={
        "weekday": 1, "start_time": "12:00", "end_time": "09:00"
    }).status_code == 400

    plan = client.post("/api/plan/generate", headers=auth, json={"mood": "normal"})
    assert plan.status_code == 201, plan.get_json()
    data = plan.get_json()["plan"]
    assert data
    for sessions in data.values():
        planned = sum(s["hours"] for s in sessions)
        assert planned <= 3.0 * 0.9 + 0.001

    current = client.get("/api/plan/current", headers=auth).get_json()
    assert current["plan"] == data

    assert client.delete(f"/api/exams/{exam_id}", headers=auth).status_code == 200
    assert client.post("/api/plan/generate", headers=auth, json={}).status_code == 400


def test_sessions_dashboard_analytics_and_reschedule(client, auth):
    _create_exam(client, auth, days=12)
    client.put("/api/availability", headers=auth, json={
        "availability": {str(d): 3 for d in range(7)}
    })
    client.post("/api/plan/generate", headers=auth, json={"mood": "normal"})

    for hours, rating, struggled in [(2, 5, ""), (1, 2, "integration by parts"), (0.5, 2, "limits")]:
        res = client.post("/api/sessions", headers=auth, json={
            "subject": "Math", "exam": "Finals", "planned_hours": 2,
            "completed_hours": hours, "self_rating": rating,
            "duration_minutes": int(hours * 60),
            "topics_covered": "calculus", "struggled_with": struggled,
            "needs_revision": True,
        })
        assert res.status_code == 201, res.get_json()

    first = client.get("/api/sessions", headers=auth).get_json()["sessions"]
    assert len(first) == 3
    assert first[0]["points_earned"] >= 10

    dashboard = client.get("/api/dashboard", headers=auth).get_json()["dashboard"]
    assert dashboard["total_sessions"] == 3
    assert dashboard["streak"]["current"] == 1
    assert "Math" in dashboard["weak_subjects"]
    assert dashboard["today"]["completed_hours"] == 3.5
    assert dashboard["today"]["sessions"]

    analytics = client.get("/api/analytics", headers=auth).get_json()["analytics"]
    assert analytics["weekly"]
    assert analytics["monthly"]
    assert analytics["exam_progress"][0]["exam"] == "Finals"
    assert analytics["productive_days"]["by_weekday"]

    recs = client.get("/api/recommendations", headers=auth).get_json()
    assert recs["recommendations"]
    assert recs["predicted_hours"]["predicted_hours"] > 0

    reschedule = client.post("/api/plan/reschedule", headers=auth, json={
        "date": date.today().isoformat(), "subject": "Math", "missed_hours": 0.5
    })
    assert reschedule.status_code == 200
    assert reschedule.get_json()["rescheduled_hours"] + reschedule.get_json()["unplaced_hours"] == 0.5


def test_calendar_tasks_crud(client, auth):
    today = date.today().isoformat()
    created = client.post("/api/tasks", headers=auth, json={
        "title": "Read chapter 4", "date": today, "start_time": "09:00", "end_time": "10:00",
        "category": "study",
    })
    assert created.status_code == 201, created.get_json()
    task = created.get_json()["task"]
    assert task["title"] == "Read chapter 4"

    untimed = client.post("/api/tasks", headers=auth, json={"title": "Buy notebooks", "date": today, "category": "personal"})
    assert untimed.status_code == 201

    assert client.post("/api/tasks", headers=auth, json={"title": "X", "date": today, "start_time": "10:00"}).status_code == 400
    assert client.post("/api/tasks", headers=auth, json={
        "title": "X", "date": today, "start_time": "10:00", "end_time": "09:00"
    }).status_code == 400
    assert client.post("/api/tasks", headers=auth, json={"title": "X", "date": today, "category": "unknown"}).status_code == 400

    listed = client.get(f"/api/tasks?start={today}&end={today}", headers=auth).get_json()["tasks"]
    assert len(listed) == 2

    updated = client.put(f"/api/tasks/{task['id']}", headers=auth, json={"completed": True, "title": "Read chapter 5"})
    assert updated.status_code == 200
    assert updated.get_json()["task"]["completed"] is True

    assert client.delete(f"/api/tasks/{task['id']}", headers=auth).status_code == 200
    assert len(client.get("/api/tasks", headers=auth).get_json()["tasks"]) == 1


def test_tasks_require_login_and_are_private(client, auth):
    assert client.get("/api/tasks").status_code == 401
    today = date.today().isoformat()
    other = client.post("/api/auth/register", json={"name": "Other", "email": "other@example.com", "password": "secret123"})
    other_auth = {"Authorization": f"Bearer {other.get_json()['token']}"}
    mine = client.post("/api/tasks", headers=auth, json={"title": "Mine", "date": today}).get_json()["task"]
    assert client.get("/api/tasks", headers=other_auth).get_json()["tasks"] == []
    assert client.put(f"/api/tasks/{mine['id']}", headers=other_auth, json={"title": "Hacked"}).status_code == 404
    assert client.delete(f"/api/tasks/{mine['id']}", headers=other_auth).status_code == 404


def test_session_validation(client, auth):
    assert client.post("/api/sessions", headers=auth, json={"subject": "Math"}).status_code == 400
    assert client.post("/api/sessions", headers=auth, json={
        "subject": "Math", "planned_hours": 2, "completed_hours": 2, "self_rating": 9
    }).status_code == 400
    assert client.post("/api/sessions", headers=auth, json={
        "subject": "Math", "planned_hours": -1, "completed_hours": 2, "self_rating": 3
    }).status_code == 400


def test_projects_and_todos_crud(client, auth):
    created = client.post("/api/projects", headers=auth, json={
        "name": "Portfolio site", "description": "Build my personal site",
        "status": "active", "due_date": (date.today() + timedelta(days=7)).isoformat(),
        "color": "lavender",
    })
    assert created.status_code == 201, created.get_json()
    project = created.get_json()["project"]
    assert project["status"] == "active"
    assert project["total_todos"] == 0 and project["progress"] == 0.0

    assert client.post("/api/projects", headers=auth, json={"name": "X", "status": "bad"}).status_code == 400
    assert client.post("/api/projects", headers=auth, json={"name": "X", "color": "red"}).status_code == 400
    assert client.post("/api/projects", headers=auth, json={"name": "X", "due_date": "nope"}).status_code == 400

    todo_add = client.post(f"/api/projects/{project['id']}/todos", headers=auth, json={
        "title": "Design home page", "due_date": (date.today() + timedelta(days=3)).isoformat(),
    })
    assert todo_add.status_code == 201, todo_add.get_json()
    todo = todo_add.get_json()["todo"]
    second = client.post(f"/api/projects/{project['id']}/todos", headers=auth, json={"title": "Buy domain"})
    assert second.get_json()["project"]["total_todos"] == 2

    done = client.put(f"/api/projects/{project['id']}/todos/{todo['id']}", headers=auth, json={"completed": True})
    assert done.status_code == 200
    updated_project = done.get_json()["project"]
    assert updated_project["done_todos"] == 1
    assert updated_project["progress"] == 0.5

    renamed = client.put(f"/api/projects/{project['id']}", headers=auth, json={
        "name": "Portfolio v2", "status": "done", "due_date": None,
    })
    assert renamed.get_json()["project"]["name"] == "Portfolio v2"
    assert renamed.get_json()["project"]["due_date"] is None

    assert client.delete(f"/api/projects/{project['id']}/todos/{todo['id']}", headers=auth).status_code == 200
    listed = client.get("/api/projects", headers=auth).get_json()["projects"]
    assert len(listed) == 1 and listed[0]["total_todos"] == 1

    assert client.delete(f"/api/projects/{project['id']}", headers=auth).status_code == 200
    assert client.get("/api/projects", headers=auth).get_json()["projects"] == []


def test_projects_require_login_and_are_private(client, auth):
    assert client.get("/api/projects").status_code == 401
    other = client.post("/api/auth/register", json={"name": "Other", "email": "other@example.com", "password": "secret123"})
    other_auth = {"Authorization": f"Bearer {other.get_json()['token']}"}
    project = client.post("/api/projects", headers=auth, json={"name": "Mine"}).get_json()["project"]
    todo = client.post(f"/api/projects/{project['id']}/todos", headers=auth, json={"title": "Step 1"}).get_json()["todo"]
    assert client.get("/api/projects", headers=other_auth).get_json()["projects"] == []
    assert client.get(f"/api/projects/{project['id']}", headers=other_auth).status_code == 404
    assert client.put(f"/api/projects/{project['id']}", headers=other_auth, json={"name": "Hacked"}).status_code == 404
    assert client.post(f"/api/projects/{project['id']}/todos", headers=other_auth, json={"title": "Hack"}).status_code == 404
    assert client.put(f"/api/projects/{project['id']}/todos/{todo['id']}", headers=other_auth, json={"completed": True}).status_code == 404
    assert client.delete(f"/api/projects/{project['id']}/todos/{todo['id']}", headers=other_auth).status_code == 404
    assert client.delete(f"/api/projects/{project['id']}", headers=other_auth).status_code == 404


def test_stopwatch_autosave_adds_time_and_clears(client, auth):
    assert client.post("/api/sessions/autosave", json={"seconds": 60}).status_code == 401

    first = client.post("/api/sessions/autosave", headers=auth, json={
        "seconds": 60, "subject": "Math", "session_type": "study",
    })
    assert first.status_code == 201
    session = first.get_json()["session"]
    assert session["autosaved"] is True
    assert session["duration_minutes"] == 1
    assert session["points_earned"] == 0

    second = client.post("/api/sessions/autosave", headers=auth, json={
        "seconds": 120, "subject": "Math", "session_type": "study",
    })
    again = second.get_json()["session"]
    assert again["id"] == session["id"]
    assert again["duration_minutes"] == 3
    assert again["completed_hours"] == 0.05

    listed = client.get("/api/sessions", headers=auth).get_json()["sessions"]
    assert len(listed) == 1

    cleared = client.delete("/api/sessions/autosave", headers=auth)
    assert cleared.status_code == 200
    assert cleared.get_json()["deleted"] == 1
    assert client.get("/api/sessions", headers=auth).get_json()["sessions"] == []


def test_session_without_self_rating_uses_neutral_default(client, auth):
    res = client.post("/api/sessions", headers=auth, json={
        "subject": "General study", "planned_hours": 0.5, "completed_hours": 0.5,
    })
    assert res.status_code == 201, res.get_json()
    assert res.get_json()["session"]["self_rating"] == 3
