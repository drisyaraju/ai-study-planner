from flask import Blueprint, g, jsonify

from ..auth import login_required
from ..errors import ApiError
from ..models import TodoItem, db
from ..validation import get_json, require_fields, text

todos_bp = Blueprint("todos", __name__, url_prefix="/api/todos")


def _get_todo(todo_id):
    todo = TodoItem.query.filter_by(id=todo_id, user_id=g.user.id).first()
    if todo is None:
        raise ApiError("To-do item not found", 404)
    return todo


def _clean_completed(value):
    if not isinstance(value, bool):
        raise ApiError("'completed' must be true or false")
    return value


@todos_bp.get("")
@login_required
def list_todos():
    rows = (
        TodoItem.query.filter_by(user_id=g.user.id)
        .order_by(TodoItem.completed.asc(), TodoItem.created_at.desc(), TodoItem.id.desc())
        .all()
    )
    return jsonify({"todos": [t.to_dict() for t in rows]})


@todos_bp.post("")
@login_required
def create_todo():
    data = get_json()
    require_fields(data, ["title"])
    todo = TodoItem(user_id=g.user.id, title=text(data["title"], "title", 300))
    db.session.add(todo)
    db.session.commit()
    return jsonify({"todo": todo.to_dict()}), 201


@todos_bp.put("/<int:todo_id>")
@login_required
def update_todo(todo_id):
    todo = _get_todo(todo_id)
    data = get_json()
    require_fields(data, ["completed"])
    todo.completed = _clean_completed(data["completed"])
    db.session.commit()
    return jsonify({"todo": todo.to_dict()})


@todos_bp.delete("/<int:todo_id>")
@login_required
def delete_todo(todo_id):
    todo = _get_todo(todo_id)
    db.session.delete(todo)
    db.session.commit()
    return jsonify({"success": True})
