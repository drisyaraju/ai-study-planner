from flask import Blueprint, g, jsonify

from ..auth import login_required
from ..errors import ApiError
from ..models import Project, ProjectTodo, db
from ..validation import get_json, iso_date, require_fields, text

projects_bp = Blueprint("projects", __name__, url_prefix="/api/projects")

STATUSES = ("active", "planned", "paused", "done")
COLORS = ("lavender", "mint", "lime", "pink", "blue")


def _clean_choice(value, name, allowed):
    choice = str(value or "").strip().lower()
    if choice not in allowed:
        raise ApiError(f"'{name}' must be one of: " + ", ".join(allowed))
    return choice


def _clean_due(value):
    if value in (None, ""):
        return None
    return iso_date(value, "due_date", allow_past=True)


def _clean_bool(value, name):
    if not isinstance(value, bool):
        raise ApiError(f"'{name}' must be true or false")
    return value


def _get_project(project_id):
    project = Project.query.filter_by(id=project_id, user_id=g.user.id).first()
    if project is None:
        raise ApiError("Project not found", 404)
    return project


def _get_todo(project, todo_id):
    todo = ProjectTodo.query.filter_by(id=todo_id, project_id=project.id).first()
    if todo is None:
        raise ApiError("To-do item not found", 404)
    return todo


@projects_bp.get("")
@login_required
def list_projects():
    rows = (
        Project.query.filter_by(user_id=g.user.id)
        .order_by(Project.created_at.desc(), Project.id.desc())
        .all()
    )
    return jsonify({"projects": [p.to_dict() for p in rows]})


@projects_bp.post("")
@login_required
def create_project():
    data = get_json()
    require_fields(data, ["name"])
    project = Project(
        user_id=g.user.id,
        name=text(data["name"], "name", 120),
        description=text(data.get("description") or "", "description", 2000, required=False),
        status=_clean_choice(data.get("status") or "active", "status", STATUSES),
        due_date=_clean_due(data.get("due_date")),
        color=_clean_choice(data.get("color") or "lavender", "color", COLORS),
    )
    db.session.add(project)
    db.session.commit()
    return jsonify({"project": project.to_dict()}), 201


@projects_bp.get("/<int:project_id>")
@login_required
def get_project(project_id):
    return jsonify({"project": _get_project(project_id).to_dict()})


@projects_bp.put("/<int:project_id>")
@login_required
def update_project(project_id):
    project = _get_project(project_id)
    data = get_json()
    if "name" in data:
        project.name = text(data["name"], "name", 120)
    if "description" in data:
        project.description = text(data["description"] or "", "description", 2000, required=False)
    if "status" in data:
        project.status = _clean_choice(data["status"], "status", STATUSES)
    if "due_date" in data:
        project.due_date = _clean_due(data["due_date"])
    if "color" in data:
        project.color = _clean_choice(data["color"], "color", COLORS)
    db.session.commit()
    return jsonify({"project": project.to_dict()})


@projects_bp.delete("/<int:project_id>")
@login_required
def delete_project(project_id):
    project = _get_project(project_id)
    db.session.delete(project)
    db.session.commit()
    return jsonify({"success": True})


@projects_bp.post("/<int:project_id>/todos")
@login_required
def create_todo(project_id):
    project = _get_project(project_id)
    data = get_json()
    require_fields(data, ["title"])
    todo = ProjectTodo(
        project_id=project.id,
        title=text(data["title"], "title", 200),
        completed=_clean_bool(data.get("completed", False), "completed"),
        due_date=_clean_due(data.get("due_date")),
    )
    db.session.add(todo)
    db.session.commit()
    return jsonify({"project": project.to_dict(), "todo": todo.to_dict()}), 201


@projects_bp.put("/<int:project_id>/todos/<int:todo_id>")
@login_required
def update_todo(project_id, todo_id):
    project = _get_project(project_id)
    todo = _get_todo(project, todo_id)
    data = get_json()
    if "title" in data:
        todo.title = text(data["title"], "title", 200)
    if "completed" in data:
        todo.completed = _clean_bool(data["completed"], "completed")
    if "due_date" in data:
        todo.due_date = _clean_due(data["due_date"])
    db.session.commit()
    return jsonify({"project": project.to_dict(), "todo": todo.to_dict()})


@projects_bp.delete("/<int:project_id>/todos/<int:todo_id>")
@login_required
def delete_todo(project_id, todo_id):
    project = _get_project(project_id)
    todo = _get_todo(project, todo_id)
    db.session.delete(todo)
    db.session.commit()
    return jsonify({"project": project.to_dict(), "success": True})
