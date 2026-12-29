from datetime import timedelta

from flask import Blueprint, g, jsonify

from ..auth import login_required
from ..errors import ApiError
from ..models import (
    CalendarTask, NotificationSetting, Project, ProjectTodo, ReminderLog, ReminderSnooze, db,
)
from ..services.email import EmailNotConfigured, EmailSendError, email_configured, send_email
from ..services.push import push_configured
from ..services.recurrence import spawn_next_task
from ..services.reminders import DEFAULT_SETTING, due_for_browser, get_setting, utc_now_naive
from ..validation import get_json, hhmm, integer, text

reminders_bp = Blueprint("reminders", __name__, url_prefix="/api/reminders")


def _settings_payload(user):
    return {
        "settings": get_setting(user),
        "email_address": user.email,
        "email_configured": email_configured(),
        "push_configured": push_configured(),
    }


def _clean_bool(value, name):
    if not isinstance(value, bool):
        raise ApiError(f"'{name}' must be true or false")
    return value


def _clean_optional_time(value, name):
    if value in (None, ""):
        return ""
    return hhmm(value, name)


@reminders_bp.get("/settings")
@login_required
def get_settings():
    return jsonify(_settings_payload(g.user))


@reminders_bp.put("/settings")
@login_required
def update_settings():
    data = get_json()
    setting = NotificationSetting.query.filter_by(user_id=g.user.id).first()
    if setting is None:
        setting = NotificationSetting(user_id=g.user.id, **DEFAULT_SETTING)
        db.session.add(setting)
    if "email_enabled" in data:
        setting.email_enabled = _clean_bool(data["email_enabled"], "email_enabled")
    if "browser_enabled" in data:
        setting.browser_enabled = _clean_bool(data["browser_enabled"], "browser_enabled")
    if "lead_minutes" in data:
        setting.lead_minutes = integer(data["lead_minutes"], "lead_minutes", 0, 180)
    if "daily_time" in data:
        setting.daily_time = hhmm(data["daily_time"], "daily_time")
    if "quiet_start" in data:
        setting.quiet_start = _clean_optional_time(data["quiet_start"], "quiet_start")
    if "quiet_end" in data:
        setting.quiet_end = _clean_optional_time(data["quiet_end"], "quiet_end")
    if bool(setting.quiet_start) != bool(setting.quiet_end):
        raise ApiError("Add both a quiet start time and a quiet end time, or leave both empty")
    db.session.commit()
    return jsonify(_settings_payload(g.user))


@reminders_bp.get("/due")
@login_required
def due_reminders():
    reminders = due_for_browser(g.user)
    return jsonify({"reminders": reminders, "count": len(reminders)})


@reminders_bp.post("/snooze")
@login_required
def snooze_reminder():
    data = get_json()
    key = text(data.get("key"), "key", 220)
    minutes = integer(data.get("minutes", 10), "minutes", 1, 1440)
    # Clear the "already sent" mark so the reminder can fire again after the wait.
    ReminderLog.query.filter_by(
        user_id=g.user.id, channel="browser", reminder_key=key
    ).delete()
    until = utc_now_naive() + timedelta(minutes=minutes)
    row = ReminderSnooze.query.filter_by(user_id=g.user.id, reminder_key=key).first()
    if row is None:
        row = ReminderSnooze(user_id=g.user.id, reminder_key=key, until=until)
        db.session.add(row)
    else:
        row.until = until
    db.session.commit()
    return jsonify({"success": True, "snoozed_until": until.isoformat()})


@reminders_bp.post("/done")
@login_required
def complete_reminder():
    data = get_json()
    key = text(data.get("key"), "key", 220)
    parts = key.split(":")
    kind = parts[0]
    if kind == "task" and len(parts) >= 2 and parts[1].isdigit():
        task = CalendarTask.query.filter_by(id=int(parts[1]), user_id=g.user.id).first()
        if task is not None and not task.completed:
            task.completed = True
            spawn_next_task(task)
    elif kind == "todo" and len(parts) >= 2 and parts[1].isdigit():
        todo = (
            ProjectTodo.query.join(Project, ProjectTodo.project_id == Project.id)
            .filter(
                ProjectTodo.id == int(parts[1]),
                Project.user_id == g.user.id,
                ProjectTodo.completed.is_(False),
            )
            .first()
        )
        if todo is not None:
            todo.completed = True
    ReminderSnooze.query.filter_by(user_id=g.user.id, reminder_key=key).delete()
    db.session.commit()
    return jsonify({"success": True})


@reminders_bp.post("/test-email")
@login_required
def send_test_email():
    if not email_configured():
        raise ApiError(
            "Email is not set up on the server yet. Add RESEND_API_KEY to the backend .env file.",
            400,
        )
    text_body = (
        f"Hi {g.user.name or 'there'},\n\n"
        "This is a test email from AdaptiveStudy. Email reminders are working.\n\n"
        "You can turn email reminders on or off in Reminders settings."
    )
    html_body = (
        "<div style='font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5'>"
        f"<p>Hi {g.user.name or 'there'},</p>"
        "<p>This is a test email from AdaptiveStudy. Email reminders are working.</p>"
        "<p>You can turn email reminders on or off in Reminders settings.</p></div>"
    )
    try:
        send_email(g.user.email, "AdaptiveStudy test email", text_body, html_body)
    except EmailNotConfigured as exc:
        raise ApiError(str(exc), 400)
    except EmailSendError as exc:
        raise ApiError(str(exc), 502)
    return jsonify({"success": True, "message": f"Test email sent to {g.user.email}."})
