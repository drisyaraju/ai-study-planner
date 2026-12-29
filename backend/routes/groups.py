"""Small study groups: share a weekly hour goal and see each other's progress."""

import secrets
from datetime import date, timedelta

from flask import Blueprint, g, jsonify

from ..auth import login_required
from ..errors import ApiError
from ..models import GroupMember, StudyGroup, User, db
from ..services.recommendations import calculate_streaks
from ..validation import get_json, number, require_fields, text

groups_bp = Blueprint("groups", __name__, url_prefix="/api/groups")


def _new_invite_code():
    for _ in range(10):
        code = secrets.token_hex(3).upper()
        if StudyGroup.query.filter_by(invite_code=code).first() is None:
            return code
    raise ApiError("Could not create an invite code. Try again.", 500)


def _week_start(today):
    return today - timedelta(days=today.weekday())


def _member_payload(user, today, week_start):
    sessions = [s.to_dict() for s in user.sessions]
    streak = calculate_streaks(sessions)
    week_hours = sum(
        float(s["completed_hours"] or 0)
        for s in sessions
        if week_start <= date.fromisoformat(s["date"]) <= today
    )
    return {
        "id": user.id,
        "name": user.name or user.email,
        "streak": streak["current"],
        "week_hours": round(week_hours, 2),
    }


def _group_payload(group, me):
    today = date.today()
    week_start = _week_start(today)
    members = sorted(
        (_member_payload(member.user, today, week_start) for member in group.members if member.user),
        key=lambda item: (-item["week_hours"], item["name"].lower()),
    )
    return {
        "id": group.id,
        "name": group.name,
        "invite_code": group.invite_code,
        "owner_id": group.owner_id,
        "weekly_goal_hours": group.weekly_goal_hours,
        "is_owner": group.owner_id == me.id,
        "members": members,
    }


def _get_group(group_id):
    group = StudyGroup.query.filter_by(id=group_id).first()
    if group is None:
        raise ApiError("Study group not found", 404)
    return group


def _is_member(group, user_id):
    return any(member.user_id == user_id for member in group.members)


@groups_bp.get("")
@login_required
def list_groups():
    rows = (
        StudyGroup.query.join(GroupMember, GroupMember.group_id == StudyGroup.id)
        .filter(GroupMember.user_id == g.user.id)
        .order_by(StudyGroup.created_at.desc(), StudyGroup.id.desc())
        .all()
    )
    return jsonify({"groups": [_group_payload(group, g.user) for group in rows]})


@groups_bp.post("")
@login_required
def create_group():
    data = get_json()
    require_fields(data, ["name"])
    goal = number(data.get("weekly_goal_hours", 10), "weekly_goal_hours", 1, 168)
    group = StudyGroup(
        name=text(data["name"], "name", 120),
        invite_code=_new_invite_code(),
        owner_id=g.user.id,
        weekly_goal_hours=goal,
    )
    db.session.add(group)
    db.session.flush()
    db.session.add(GroupMember(group_id=group.id, user_id=g.user.id))
    db.session.commit()
    return jsonify({"group": _group_payload(group, g.user)}), 201


@groups_bp.post("/join")
@login_required
def join_group():
    data = get_json()
    require_fields(data, ["invite_code"])
    code = str(data["invite_code"]).strip().upper()
    group = StudyGroup.query.filter_by(invite_code=code).first()
    if group is None:
        raise ApiError("No study group has that invite code. Check the code and try again.", 404)
    if not _is_member(group, g.user.id):
        db.session.add(GroupMember(group_id=group.id, user_id=g.user.id))
        db.session.commit()
    return jsonify({"group": _group_payload(group, g.user)})


@groups_bp.post("/<int:group_id>/leave")
@login_required
def leave_group(group_id):
    group = _get_group(group_id)
    if not _is_member(group, g.user.id):
        raise ApiError("You are not in this group", 404)
    if group.owner_id == g.user.id:
        # The owner leaving removes the group for everyone.
        db.session.delete(group)
    else:
        GroupMember.query.filter_by(group_id=group.id, user_id=g.user.id).delete()
    db.session.commit()
    return jsonify({"success": True})


@groups_bp.delete("/<int:group_id>")
@login_required
def delete_group(group_id):
    group = _get_group(group_id)
    if group.owner_id != g.user.id:
        raise ApiError("Only the group owner can delete this group", 403)
    db.session.delete(group)
    db.session.commit()
    return jsonify({"success": True})
