"""Export tasks and exams as an iCalendar feed (.ics) for phone calendars."""

import hashlib
import hmac
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, g, jsonify, request

from ..auth import login_required
from ..errors import ApiError
from ..models import CalendarTask, Exam, Project, User


calendar_bp = Blueprint("calendar", __name__, url_prefix="/api/calendar")


def _signature(user_id):
    secret = str(current_app.config.get("SECRET_KEY") or "").encode("utf-8")
    message = f"ics:{user_id}".encode("utf-8")
    return hmac.new(secret, message, hashlib.sha256).hexdigest()[:32]


def _token(user_id):
    return f"{user_id}.{_signature(user_id)}"


def _user_from_token(token):
    if not isinstance(token, str) or "." not in token:
        return None
    raw_id, signature = token.split(".", 1)
    if not raw_id.isascii() or not raw_id.isdigit():
        return None
    expected = _signature(raw_id)
    # Compare bytes: compare_digest raises TypeError for non-ASCII text.
    if not hmac.compare_digest(signature.encode("utf-8"), expected.encode("utf-8")):
        return None
    return User.query.filter_by(id=int(raw_id)).first()


def _escape(value):
    text = str(value or "")
    text = text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
    return text.replace("\r\n", "\\n").replace("\n", "\\n").replace("\r", "\\n")


def _all_day(date_value):
    return date_value.strftime("%Y%m%d")


def _local_dt(date_value, time_value):
    hours, minutes = time_value.split(":")
    return f"{date_value.strftime('%Y%m%d')}T{int(hours):02d}{int(minutes):02d}00"


def _event(uid, summary, start_lines, description=""):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VEVENT",
        f"UID:{uid}",
        f"DTSTAMP:{stamp}",
        f"SUMMARY:{_escape(summary)}",
    ]
    lines.extend(start_lines)
    if description:
        lines.append(f"DESCRIPTION:{_escape(description)}")
    lines.append("END:VEVENT")
    return lines


def _build_ics(user):
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//AdaptiveStudy//Study Planner//EN",
        "CALSCALE:GREGORIAN",
        "X-WR-CALNAME:AdaptiveStudy",
    ]
    for task in user.tasks:
        summary = task.title
        if task.start_time and task.end_time:
            when = [
                f"DTSTART:{_local_dt(task.date, task.start_time)}",
                f"DTEND:{_local_dt(task.date, task.end_time)}",
            ]
        else:
            when = [
                f"DTSTART;VALUE=DATE:{_all_day(task.date)}",
                f"DTEND;VALUE=DATE:{_all_day(task.date + timedelta(days=1))}",
            ]
        lines.extend(_event(
            f"task-{task.id}@adaptivestudy", summary, when,
            f"Category: {task.category}",
        ))
    for exam in user.exams:
        exam_end = exam.end_date or exam.date
        lines.extend(_event(
            f"exam-{exam.id}@adaptivestudy", f"Exam: {exam.name}",
            [
                f"DTSTART;VALUE=DATE:{_all_day(exam.date)}",
                f"DTEND;VALUE=DATE:{_all_day(exam_end + timedelta(days=1))}",
            ],
            ", ".join(subject.name for subject in exam.subjects),
        ))
    projects = Project.query.filter_by(user_id=user.id).all()
    for project in projects:
        if project.status == "done" or not project.due_date:
            continue
        lines.extend(_event(
            f"project-{project.id}@adaptivestudy", f"Project due: {project.name}",
            [
                f"DTSTART;VALUE=DATE:{_all_day(project.due_date)}",
                f"DTEND;VALUE=DATE:{_all_day(project.due_date + timedelta(days=1))}",
            ],
            project.description,
        ))
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


@calendar_bp.get("/link")
@login_required
def calendar_link():
    token = _token(g.user.id)
    return jsonify({
        "path": f"/calendar/ics?token={token}",
    })


@calendar_bp.get("/ics")
def calendar_ics():
    user = _user_from_token(request.args.get("token"))
    if user is None:
        raise ApiError("Invalid calendar link", 403)
    body = _build_ics(user)
    return body, 200, {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": "inline; filename=\"adaptivestudy.ics\"",
        "Cache-Control": "no-cache",
    }
