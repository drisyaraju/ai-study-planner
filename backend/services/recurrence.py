"""Create the next copy of a repeating calendar task when it is completed."""

from datetime import timedelta

from ..models import CalendarTask, db


def spawn_next_task(task):
    """Return the next open copy of a repeating task, or None when it stops."""
    if task.repeat not in ("daily", "weekly"):
        return None
    step = 1 if task.repeat == "daily" else 7
    next_date = task.date + timedelta(days=step)
    if task.repeat_until and next_date > task.repeat_until:
        return None
    exists = CalendarTask.query.filter_by(
        user_id=task.user_id, title=task.title, date=next_date
    ).first()
    if exists is not None:
        return None
    copy = CalendarTask(
        user_id=task.user_id,
        title=task.title,
        date=next_date,
        start_time=task.start_time,
        end_time=task.end_time,
        category=task.category,
        notes=task.notes,
        completed=False,
        repeat=task.repeat,
        repeat_until=task.repeat_until,
    )
    db.session.add(copy)
    return copy
