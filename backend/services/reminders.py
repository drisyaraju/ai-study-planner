"""Build due reminders for a user and deliver them by browser or email.

Rules (all times use the server's local clock):
  - Timed calendar task: reminder `lead_minutes` before its start time.
  - Untimed task: due-today reminder at `daily_time`; older open tasks: overdue reminder.
  - Project to-do due today/overdue, project due today/tomorrow: at `daily_time`.
  - Today's study plan and each revision review today: at `daily_time`.
  - Exam tomorrow: at `daily_time`.
Every reminder has a stable key. ReminderLog stops the same reminder from being
delivered twice on the same channel.
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from flask import current_app
from sqlalchemy.exc import IntegrityError

from ..models import (
    CalendarTask, NotificationSetting, Plan, Project, ProjectTodo, PushSubscription,
    ReminderLog, ReminderSnooze, User, db,
)
from .email import EmailNotConfigured, EmailSendError, email_configured, send_email
from .push import PushExpired, PushNotConfigured, PushSendError, push_configured, send_push

CHANNEL_BROWSER = "browser"
CHANNEL_EMAIL = "email"

DEFAULT_SETTING = {
    "email_enabled": False,
    "browser_enabled": False,
    "lead_minutes": 15,
    "daily_time": "08:00",
    "quiet_start": "",
    "quiet_end": "",
}


def get_setting(user):
    row = NotificationSetting.query.filter_by(user_id=user.id).first()
    if row is None:
        return dict(DEFAULT_SETTING)
    return row.to_dict()


def _minutes(value):
    hours, mins = value.split(":")
    return int(hours) * 60 + int(mins)


def _user_now(user, now=None):
    """Return `now` in the user's time zone, or the server clock if none is set."""
    tz_name = getattr(user, "timezone", "") or ""
    if not tz_name:
        return now or datetime.now()
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        return now or datetime.now()
    if now is None:
        return datetime.now(tz)
    if now.tzinfo is None:
        return now
    return now.astimezone(tz)


def _in_quiet_hours(setting, now):
    """True when `now` (in the user's local time) is inside the quiet window."""
    start = setting.get("quiet_start") or ""
    end = setting.get("quiet_end") or ""
    if not start or not end or start == end:
        return False
    now_min = now.hour * 60 + now.minute
    start_min = _minutes(start)
    end_min = _minutes(end)
    if start_min < end_min:
        return start_min <= now_min < end_min
    # Window crosses midnight, for example 22:00 to 07:00.
    return now_min >= start_min or now_min < end_min


def utc_now_naive():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _snoozed_keys(user_id):
    now_utc = utc_now_naive()
    rows = ReminderSnooze.query.filter_by(user_id=user_id).all()
    return {row.reminder_key for row in rows if row.until > now_utc}


def _format_start(value):
    hours, mins = value.split(":")
    hour = int(hours)
    suffix = "AM" if hour < 12 else "PM"
    hour12 = 12 if hour % 12 == 0 else hour % 12
    return f"{hour12}:{mins} {suffix}"


def collect_reminders(user, now=None):
    """Return every reminder that is due right now for this user (not yet deduplicated)."""
    setting = get_setting(user)
    now = _user_now(user, now)
    lead = int(setting["lead_minutes"])
    now_min = now.hour * 60 + now.minute
    at_daily = now_min >= _minutes(setting["daily_time"])
    today = now.date()
    tomorrow = today + timedelta(days=1)
    items = []

    def add(key, kind, title, body):
        items.append({"key": key, "kind": kind, "title": title, "body": body})

    # Calendar tasks
    tasks = CalendarTask.query.filter_by(user_id=user.id, completed=False).all()
    for task in tasks:
        if task.date == today:
            if task.start_time:
                start_min = _minutes(task.start_time)
                if start_min - lead <= now_min < start_min:
                    window = f"{_format_start(task.start_time)}"
                    if task.end_time:
                        window += f" – {_format_start(task.end_time)}"
                    add(
                        f"task:{task.id}:{today}:start", "task",
                        f"Starting soon: {task.title}",
                        f"{task.title} starts at {window}.",
                    )
                elif at_daily and now_min < start_min - lead:
                    add(
                        f"task:{task.id}:{today}:today", "task",
                        f"Task due today: {task.title}",
                        f"{_format_start(task.start_time)} – {_format_start(task.end_time or task.start_time)}.",
                    )
            elif at_daily:
                add(
                    f"task:{task.id}:{today}:today", "task",
                    f"Task due today: {task.title}",
                    f"Don't forget: {task.title} ({task.category}).",
                )
        elif task.date < today and at_daily:
            add(
                f"task:{task.id}:{today}:overdue", "task",
                f"Overdue task: {task.title}",
                f"{task.title} was planned for {task.date.isoformat()} and is not done yet.",
            )

    if at_daily:
        projects = Project.query.filter_by(user_id=user.id).all()
        project_names = {p.id: p.name for p in projects}

        todos = (
            ProjectTodo.query.join(Project, ProjectTodo.project_id == Project.id)
            .filter(Project.user_id == user.id, ProjectTodo.completed.is_(False))
            .all()
        )
        for todo in todos:
            if not todo.due_date:
                continue
            project_name = project_names.get(todo.project_id, "your project")
            if todo.due_date == today:
                add(
                    f"todo:{todo.id}:{today}:due", "todo",
                    f"To-do due today: {todo.title}",
                    f"Project: {project_name}.",
                )
            elif todo.due_date < today:
                add(
                    f"todo:{todo.id}:{today}:overdue", "todo",
                    f"Overdue to-do: {todo.title}",
                    f"Project: {project_name}. It was due {todo.due_date.isoformat()}.",
                )

        for project in projects:
            if project.status == "done" or not project.due_date:
                continue
            done = sum(1 for t in project.todos if t.completed)
            total = len(project.todos)
            progress = f"{done} of {total} to-dos done."
            if project.due_date == today:
                add(
                    f"project:{project.id}:{project.due_date}:due", "project",
                    f"Project due today: {project.name}", progress,
                )
            elif project.due_date == tomorrow:
                add(
                    f"project:{project.id}:{project.due_date}:soon", "project",
                    f"Project due tomorrow: {project.name}", progress,
                )

        plan_row = (
            Plan.query.filter_by(user_id=user.id, is_active=True)
            .order_by(Plan.id.desc()).first()
        )
        sessions = ((plan_row.data or {}) if plan_row else {}).get(today.isoformat()) or []
        if sessions:
            total_hours = round(sum(float(s.get("hours", 0) or 0) for s in sessions), 2)
            parts = ", ".join(
                f"{s.get('subject')} ({s.get('hours')}h)" for s in sessions
            )
            add(
                f"plan:{today}", "plan",
                f"Today's study plan: {len(sessions)} session(s), {total_hours}h",
                f"{parts}.",
            )
            for index, session in enumerate(sessions):
                if session.get("type") == "revision" or session.get("review_interval"):
                    exam = session.get("exam") or "your exam"
                    add(
                        f"revision:{today}:{index}:{session.get('subject')}", "revision",
                        f"Revision review today: {session.get('subject')}",
                        f"Review your notes for {session.get('subject')} "
                        f"({session.get('hours')}h) for {exam}.",
                    )

    for exam in user.exams:
        if exam.date == tomorrow:
            add(
                f"exam:{exam.id}:{exam.date}:1d", "exam",
                f"Exam tomorrow: {exam.name}",
                f"{len(exam.subjects)} subject(s). Check your plan for today.",
            )

    return items


def _sent_keys(user_id, channel, keys):
    if not keys:
        return set()
    rows = ReminderLog.query.filter(
        ReminderLog.user_id == user_id,
        ReminderLog.channel == channel,
        ReminderLog.reminder_key.in_(keys),
    ).all()
    return {row.reminder_key for row in rows}


def _log_sent(user_id, channel, keys):
    for key in keys:
        db.session.add(ReminderLog(user_id=user_id, channel=channel, reminder_key=key))
    try:
        db.session.commit()
    except IntegrityError:
        # Another worker saved the same reminder at the same moment.
        db.session.rollback()


def due_for_browser(user, now=None):
    """Return due browser reminders once, then remember that they were delivered."""
    setting = get_setting(user)
    if not setting["browser_enabled"]:
        return []
    local_now = _user_now(user, now)
    if _in_quiet_hours(setting, local_now):
        return []
    items = collect_reminders(user, local_now)
    snoozed = _snoozed_keys(user.id)
    sent = _sent_keys(user.id, CHANNEL_BROWSER, [i["key"] for i in items])
    due = [i for i in items if i["key"] not in sent and i["key"] not in snoozed]
    if due:
        _log_sent(user.id, CHANNEL_BROWSER, [i["key"] for i in due])
    return due


def _email_body(user, items, now):
    lines = [
        f"Hi {user.name or 'there'},",
        "",
        f"Here are your AdaptiveStudy reminders for {now.date().isoformat()}:",
        "",
    ]
    for item in items:
        lines.append(f"- {item['title']}: {item['body']}")
    lines += [
        "",
        "Open AdaptiveStudy to see your plan, tasks and projects.",
        "You can turn email reminders off in Reminders settings.",
    ]
    return "\n".join(lines)


def _email_html(user, items, now):
    rows = "".join(
        f"<li style='margin-bottom:10px'><strong>{item['title']}</strong><br>"
        f"<span style='color:#555'>{item['body']}</span></li>"
        for item in items
    )
    return (
        "<div style='font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5'>"
        f"<p>Hi {user.name or 'there'},</p>"
        f"<p>Here are your AdaptiveStudy reminders for {now.date().isoformat()}:</p>"
        f"<ul style='padding-left:18px'>{rows}</ul>"
        "<p>Open AdaptiveStudy to see your plan, tasks and projects.<br>"
        "<span style='color:#777'>You can turn email reminders off in Reminders settings.</span></p>"
        "</div>"
    )


def send_due_email_reminders(now=None):
    """Send one combined email per user with email reminders turned on."""
    if not email_configured():
        return {"configured": False, "sent": 0, "failed": 0}
    settings = NotificationSetting.query.filter_by(email_enabled=True).all()
    sent = 0
    failed = 0
    for setting in settings:
        user = db.session.get(User, setting.user_id)
        if user is None:
            continue
        local_now = _user_now(user, now)
        if _in_quiet_hours(setting.to_dict(), local_now):
            continue
        items = collect_reminders(user, local_now)
        snoozed = _snoozed_keys(user.id)
        already = _sent_keys(user.id, CHANNEL_EMAIL, [i["key"] for i in items])
        due = [i for i in items if i["key"] not in already and i["key"] not in snoozed]
        if not due:
            continue
        subject = due[0]["title"] if len(due) == 1 else f"AdaptiveStudy reminders ({len(due)})"
        try:
            send_email(
                user.email, subject,
                _email_body(user, due, local_now), _email_html(user, due, local_now),
            )
        except EmailNotConfigured:
            return {"configured": False, "sent": sent, "failed": failed}
        except EmailSendError as exc:
            current_app.logger.warning("Reminder email failed for user %s: %s", user.id, exc)
            failed += 1
            continue
        _log_sent(user.id, CHANNEL_EMAIL, [i["key"] for i in due])
        sent += 1
    return {"configured": True, "sent": sent, "failed": failed}


def _push_payload(item):
    return {"title": item["title"], "body": item["body"], "tag": item["key"], "url": "/"}


def send_due_push_reminders(now=None):
    """Send due browser reminders with Web Push (works while the app is closed)."""
    if not push_configured():
        return {"configured": False, "sent": 0, "failed": 0, "removed": 0}
    sent = 0
    failed = 0
    removed = 0
    settings = NotificationSetting.query.filter_by(browser_enabled=True).all()
    for setting in settings:
        subs = PushSubscription.query.filter_by(user_id=setting.user_id).all()
        if not subs:
            continue
        user = db.session.get(User, setting.user_id)
        if user is None:
            continue
        local_now = _user_now(user, now)
        if _in_quiet_hours(setting.to_dict(), local_now):
            continue
        items = collect_reminders(user, local_now)
        snoozed = _snoozed_keys(user.id)
        already = _sent_keys(user.id, CHANNEL_BROWSER, [i["key"] for i in items])
        due = [i for i in items if i["key"] not in already and i["key"] not in snoozed]
        if not due:
            continue
        delivered = set()
        for sub in list(subs):
            try:
                for item in due:
                    send_push(sub, _push_payload(item))
                delivered.update(i["key"] for i in due)
                sent += 1
            except PushExpired:
                db.session.delete(sub)
                db.session.commit()
                removed += 1
            except PushNotConfigured:
                return {"configured": False, "sent": sent, "failed": failed, "removed": removed}
            except PushSendError as exc:
                current_app.logger.warning("Push reminder failed for user %s: %s", user.id, exc)
                # Remove the subscription so a broken device does not make the
                # worker retry the same push every 30 seconds forever.
                db.session.delete(sub)
                db.session.commit()
                removed += 1
        if delivered:
            # Same channel as in-app polling, so a reminder arrives only once.
            _log_sent(user.id, CHANNEL_BROWSER, sorted(delivered))
    return {"configured": True, "sent": sent, "failed": failed, "removed": removed}


def run_reminder_delivery(now=None):
    """Send every due reminder by Web Push and by email."""
    now = now or datetime.now()
    return {
        "push": send_due_push_reminders(now),
        "email": send_due_email_reminders(now),
    }


# Short names used by the background loop and the CLI script.
run_email_reminders = send_due_email_reminders
