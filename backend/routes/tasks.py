from flask import Blueprint, g, jsonify, request

from ..auth import login_required
from ..errors import ApiError
from ..models import CalendarTask, db
from ..services.recurrence import spawn_next_task
from ..validation import get_json, hhmm, iso_date, require_fields, text

tasks_bp = Blueprint("tasks", __name__, url_prefix="/api/tasks")

CATEGORIES = ("study", "class", "assignment", "personal", "other")
REPEATS = ("none", "daily", "weekly")


def _clean_category(value):
    category = str(value or "study").strip().lower()
    if category not in CATEGORIES:
        raise ApiError("'category' must be one of: " + ", ".join(CATEGORIES))
    return category


def _clean_times(start_raw, end_raw):
    start = hhmm(start_raw, "start_time") if start_raw else None
    end = hhmm(end_raw, "end_time") if end_raw else None
    if (start is None) != (end is None):
        raise ApiError("Add both a start time and an end time, or leave both empty")
    if start is not None and end <= start:
        raise ApiError("'end_time' must be after 'start_time'")
    return start, end


def _clean_bool(value, name):
    if not isinstance(value, bool):
        raise ApiError(f"'{name}' must be true or false")
    return value


def _clean_repeat(value):
    repeat = str(value or "none").strip().lower()
    if repeat not in REPEATS:
        raise ApiError("'repeat' must be one of: " + ", ".join(REPEATS))
    return repeat


def _clean_repeat_until(value):
    if value in (None, ""):
        return None
    return iso_date(value, "repeat_until", allow_past=True)


@tasks_bp.get("")
@login_required
def list_tasks():
    query = CalendarTask.query.filter_by(user_id=g.user.id)
    start = request.args.get("start")
    end = request.args.get("end")
    if start:
        query = query.filter(CalendarTask.date >= iso_date(start, "start", allow_past=True))
    if end:
        query = query.filter(CalendarTask.date <= iso_date(end, "end", allow_past=True))
    rows = query.order_by(CalendarTask.date, CalendarTask.start_time, CalendarTask.id).all()
    return jsonify({"tasks": [t.to_dict() for t in rows]})


@tasks_bp.post("")
@login_required
def create_task():
    data = get_json()
    require_fields(data, ["title", "date"])
    start, end = _clean_times(data.get("start_time"), data.get("end_time"))
    repeat = _clean_repeat(data.get("repeat"))
    repeat_until = _clean_repeat_until(data.get("repeat_until"))
    task_date = iso_date(data["date"], "date", allow_past=True)
    if repeat_until is not None and repeat_until < task_date:
        raise ApiError("'repeat_until' must be the task date or later")
    task = CalendarTask(
        user_id=g.user.id,
        title=text(data["title"], "title", 160),
        date=task_date,
        start_time=start,
        end_time=end,
        category=_clean_category(data.get("category")),
        notes=text(data.get("notes") or "", "notes", 2000, required=False),
        completed=_clean_bool(data.get("completed", False), "completed"),
        repeat=repeat,
        repeat_until=repeat_until,
    )
    db.session.add(task)
    db.session.commit()
    return jsonify({"task": task.to_dict()}), 201


@tasks_bp.put("/<int:task_id>")
@login_required
def update_task(task_id):
    task = CalendarTask.query.filter_by(id=task_id, user_id=g.user.id).first()
    if task is None:
        raise ApiError("Task not found", 404)
    data = get_json()
    if "title" in data:
        task.title = text(data["title"], "title", 160)
    if "date" in data:
        task.date = iso_date(data["date"], "date", allow_past=True)
    if "start_time" in data or "end_time" in data:
        start_raw = data.get("start_time") if "start_time" in data else task.start_time
        end_raw = data.get("end_time") if "end_time" in data else task.end_time
        task.start_time, task.end_time = _clean_times(start_raw, end_raw)
    if "category" in data:
        task.category = _clean_category(data["category"])
    if "notes" in data:
        task.notes = text(data["notes"] or "", "notes", 2000, required=False)
    if "repeat" in data:
        task.repeat = _clean_repeat(data["repeat"])
    if "repeat_until" in data:
        task.repeat_until = _clean_repeat_until(data["repeat_until"])
    if task.repeat_until is not None and task.repeat_until < task.date:
        raise ApiError("'repeat_until' must be the task date or later")
    if "completed" in data:
        was_completed = task.completed
        task.completed = _clean_bool(data["completed"], "completed")
        if task.completed and not was_completed:
            spawn_next_task(task)
    db.session.commit()
    return jsonify({"task": task.to_dict()})


@tasks_bp.delete("/<int:task_id>")
@login_required
def delete_task(task_id):
    task = CalendarTask.query.filter_by(id=task_id, user_id=g.user.id).first()
    if task is None:
        raise ApiError("Task not found", 404)
    db.session.delete(task)
    db.session.commit()
    return jsonify({"success": True})
