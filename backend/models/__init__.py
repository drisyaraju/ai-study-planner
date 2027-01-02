from datetime import datetime, timezone

from werkzeug.security import check_password_hash, generate_password_hash

from ..extensions import SQLAlchemy

db = SQLAlchemy()


def _now():
    return datetime.now(timezone.utc)


def _iso(value):
    return value.isoformat() if value else None


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False, default="")
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    theme = db.Column(db.String(10), nullable=False, default="dark")
    timezone = db.Column(db.String(64), nullable=False, default="")
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    exams = db.relationship(
        "Exam", back_populates="user", cascade="all, delete-orphan",
        order_by="Exam.date",
    )
    availability = db.relationship(
        "Availability", back_populates="user", cascade="all, delete-orphan",
    )
    timetable = db.relationship(
        "TimetableSlot", back_populates="user", cascade="all, delete-orphan",
    )
    sessions = db.relationship(
        "StudySession", back_populates="user", cascade="all, delete-orphan",
    )
    plans = db.relationship(
        "Plan", back_populates="user", cascade="all, delete-orphan",
    )
    tasks = db.relationship(
        "CalendarTask", back_populates="user", cascade="all, delete-orphan",
    )
    projects = db.relationship(
        "Project", back_populates="user", cascade="all, delete-orphan",
    )
    notification_setting = db.relationship(
        "NotificationSetting", back_populates="user", cascade="all, delete-orphan",
        uselist=False,
    )
    reminder_logs = db.relationship(
        "ReminderLog", back_populates="user", cascade="all, delete-orphan",
    )
    push_subscriptions = db.relationship(
        "PushSubscription", back_populates="user", cascade="all, delete-orphan",
    )
    password_resets = db.relationship(
        "PasswordReset", back_populates="user", cascade="all, delete-orphan",
    )
    group_memberships = db.relationship(
        "GroupMember", back_populates="user", cascade="all, delete-orphan",
    )
    todos = db.relationship(
        "TodoItem", back_populates="user", cascade="all, delete-orphan",
    )

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "theme": self.theme,
            "timezone": self.timezone or "",
            "created_at": _iso(self.created_at),
        }


class Exam(db.Model):
    __tablename__ = "exams"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name = db.Column(db.String(160), nullable=False)
    # First exam day. `end_date` is the last exam day (same as `date` for a
    # one-day exam). Exams made before date ranges have no end_date.
    date = db.Column(db.Date, nullable=False)
    end_date = db.Column(db.Date, nullable=True)
    revision_buffer = db.Column(db.Integer, nullable=False, default=2)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    @property
    def last_date(self):
        return self.end_date or self.date

    user = db.relationship("User", back_populates="exams")
    subjects = db.relationship(
        "Subject", back_populates="exam", cascade="all, delete-orphan",
        order_by="Subject.id",
    )

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "date": self.date.isoformat(),
            "end_date": self.last_date.isoformat(),
            "revision_buffer": self.revision_buffer,
            "subjects": [s.to_dict() for s in self.subjects],
        }


class Subject(db.Model):
    __tablename__ = "subjects"

    id = db.Column(db.Integer, primary_key=True)
    exam_id = db.Column(
        db.Integer, db.ForeignKey("exams.id", ondelete="CASCADE"), nullable=False
    )
    name = db.Column(db.String(160), nullable=False)
    difficulty = db.Column(db.Integer, nullable=False, default=3)
    hours_per_day = db.Column(db.Float, nullable=False, default=1.0)
    color = db.Column(db.String(16), nullable=False, default="#c084fc")
    importance = db.Column(db.Float, nullable=False, default=1.0)
    prerequisites = db.Column(db.JSON, nullable=False, default=list)

    exam = db.relationship("Exam", back_populates="subjects")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "difficulty": self.difficulty,
            "hours_per_day": self.hours_per_day,
            "color": self.color,
            "importance": self.importance,
            "prerequisites": self.prerequisites or [],
        }


class Availability(db.Model):
    __tablename__ = "availability"
    __table_args__ = (db.UniqueConstraint("user_id", "weekday"),)

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    weekday = db.Column(db.Integer, nullable=False)  # 0 = Monday
    hours = db.Column(db.Float, nullable=False, default=3.0)

    user = db.relationship("User", back_populates="availability")


class TimetableSlot(db.Model):
    __tablename__ = "timetable_slots"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    weekday = db.Column(db.Integer, nullable=False)
    start_time = db.Column(db.String(5), nullable=False)  # HH:MM
    end_time = db.Column(db.String(5), nullable=False)
    label = db.Column(db.String(120), nullable=False, default="College")

    user = db.relationship("User", back_populates="timetable")

    def to_dict(self):
        return {
            "id": self.id,
            "weekday": self.weekday,
            "start_time": self.start_time,
            "end_time": self.end_time,
            "label": self.label,
        }


class Plan(db.Model):
    __tablename__ = "plans"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    created_at = db.Column(db.DateTime(timezone=True), default=_now)
    mood = db.Column(db.String(16), nullable=False, default="normal")
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    data = db.Column(db.JSON, nullable=False, default=dict)

    user = db.relationship("User", back_populates="plans")

    def to_dict(self):
        return {
            "id": self.id,
            "created_at": _iso(self.created_at),
            "mood": self.mood,
            "is_active": self.is_active,
            "plan": self.data or {},
        }


class CalendarTask(db.Model):
    __tablename__ = "calendar_tasks"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title = db.Column(db.String(160), nullable=False)
    date = db.Column(db.Date, nullable=False)
    start_time = db.Column(db.String(5), nullable=True)  # HH:MM
    end_time = db.Column(db.String(5), nullable=True)
    category = db.Column(db.String(24), nullable=False, default="study")
    notes = db.Column(db.Text, nullable=False, default="")
    completed = db.Column(db.Boolean, nullable=False, default=False)
    repeat = db.Column(db.String(10), nullable=False, default="none")  # none/daily/weekly
    repeat_until = db.Column(db.Date, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="tasks")

    def to_dict(self):
        return {
            "id": self.id,
            "title": self.title,
            "date": self.date.isoformat(),
            "start_time": self.start_time,
            "end_time": self.end_time,
            "category": self.category,
            "notes": self.notes,
            "completed": self.completed,
            "repeat": self.repeat or "none",
            "repeat_until": self.repeat_until.isoformat() if self.repeat_until else None,
            "created_at": _iso(self.created_at),
        }


class Project(db.Model):
    __tablename__ = "projects"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name = db.Column(db.String(120), nullable=False)
    description = db.Column(db.Text, nullable=False, default="")
    status = db.Column(db.String(16), nullable=False, default="active")
    due_date = db.Column(db.Date, nullable=True)
    color = db.Column(db.String(16), nullable=False, default="lavender")
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="projects")
    todos = db.relationship(
        "ProjectTodo", back_populates="project", cascade="all, delete-orphan",
        order_by="ProjectTodo.id",
    )

    def to_dict(self):
        items = [t.to_dict() for t in self.todos]
        done = sum(1 for t in items if t["completed"])
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "status": self.status,
            "due_date": self.due_date.isoformat() if self.due_date else None,
            "color": self.color,
            "created_at": _iso(self.created_at),
            "todos": items,
            "total_todos": len(items),
            "done_todos": done,
            "progress": (done / len(items)) if items else 0.0,
        }


class ProjectTodo(db.Model):
    __tablename__ = "project_todos"

    id = db.Column(db.Integer, primary_key=True)
    project_id = db.Column(
        db.Integer, db.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
    )
    title = db.Column(db.String(200), nullable=False)
    completed = db.Column(db.Boolean, nullable=False, default=False)
    due_date = db.Column(db.Date, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    project = db.relationship("Project", back_populates="todos")

    def to_dict(self):
        return {
            "id": self.id,
            "project_id": self.project_id,
            "title": self.title,
            "completed": self.completed,
            "due_date": self.due_date.isoformat() if self.due_date else None,
            "created_at": _iso(self.created_at),
        }


class NotificationSetting(db.Model):
    __tablename__ = "notification_settings"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    email_enabled = db.Column(db.Boolean, nullable=False, default=False)
    browser_enabled = db.Column(db.Boolean, nullable=False, default=False)
    lead_minutes = db.Column(db.Integer, nullable=False, default=15)
    daily_time = db.Column(db.String(5), nullable=False, default="08:00")
    quiet_start = db.Column(db.String(5), nullable=False, default="")
    quiet_end = db.Column(db.String(5), nullable=False, default="")
    updated_at = db.Column(db.DateTime(timezone=True), default=_now, onupdate=_now)

    user = db.relationship("User", back_populates="notification_setting")

    def to_dict(self):
        return {
            "email_enabled": bool(self.email_enabled),
            "browser_enabled": bool(self.browser_enabled),
            "lead_minutes": int(self.lead_minutes),
            "daily_time": self.daily_time,
            "quiet_start": self.quiet_start or "",
            "quiet_end": self.quiet_end or "",
        }


class ReminderLog(db.Model):
    __tablename__ = "reminder_logs"
    __table_args__ = (
        db.UniqueConstraint("user_id", "channel", "reminder_key", name="uq_reminder_log"),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    channel = db.Column(db.String(10), nullable=False)  # "browser" or "email"
    reminder_key = db.Column(db.String(220), nullable=False)
    sent_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="reminder_logs")


class PushSubscription(db.Model):
    __tablename__ = "push_subscriptions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    endpoint = db.Column(db.Text, nullable=False, unique=True)
    p256dh = db.Column(db.String(255), nullable=False)
    auth = db.Column(db.String(255), nullable=False)
    user_agent = db.Column(db.String(255), nullable=False, default="")
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="push_subscriptions")

class StudySession(db.Model):
    __tablename__ = "study_sessions"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    subject = db.Column(db.String(160), nullable=False)
    exam = db.Column(db.String(160), nullable=False, default="")
    date = db.Column(db.Date, nullable=False)
    planned_hours = db.Column(db.Float, nullable=False, default=0.0)
    completed_hours = db.Column(db.Float, nullable=False, default=0.0)
    self_rating = db.Column(db.Integer, nullable=False, default=3)
    session_type = db.Column(db.String(16), nullable=False, default="study")
    completion_rate = db.Column(db.Float, nullable=False, default=0.0)
    duration_minutes = db.Column(db.Integer, nullable=True)
    points_earned = db.Column(db.Integer, nullable=False, default=0)
    points_breakdown = db.Column(db.JSON, nullable=False, default=list)
    # Study notes recorded after a session.
    topics_covered = db.Column(db.Text, nullable=False, default="")
    concepts_understood = db.Column(db.Text, nullable=False, default="")
    struggled_with = db.Column(db.Text, nullable=False, default="")
    needs_revision = db.Column(db.Boolean, nullable=False, default=False)
    # True for time saved by the Focus stopwatch while it still runs. The full
    # session is logged later with the normal session form and gets the points.
    autosaved = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="sessions")

    def to_dict(self):
        return {
            "id": self.id,
            "subject": self.subject,
            "exam": self.exam,
            "date": self.date.isoformat(),
            "planned_hours": self.planned_hours,
            "completed_hours": self.completed_hours,
            "self_rating": self.self_rating,
            "session_type": self.session_type,
            "completion_rate": self.completion_rate,
            "duration_minutes": self.duration_minutes,
            "points_earned": self.points_earned,
            "points_breakdown": self.points_breakdown or [],
            "topics_covered": self.topics_covered,
            "concepts_understood": self.concepts_understood,
            "struggled_with": self.struggled_with,
            "needs_revision": self.needs_revision,
            "autosaved": bool(self.autosaved),
            "created_at": _iso(self.created_at),
        }


class PasswordReset(db.Model):
    __tablename__ = "password_resets"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash = db.Column(db.String(64), nullable=False, unique=True, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="password_resets")


class ReminderSnooze(db.Model):
    __tablename__ = "reminder_snoozes"
    __table_args__ = (db.UniqueConstraint("user_id", "reminder_key", name="uq_reminder_snooze"),)

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    reminder_key = db.Column(db.String(220), nullable=False)
    # Stored as naive UTC.
    until = db.Column(db.DateTime, nullable=False)


class StudyGroup(db.Model):
    __tablename__ = "study_groups"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    invite_code = db.Column(db.String(16), nullable=False, unique=True, index=True)
    owner_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    weekly_goal_hours = db.Column(db.Float, nullable=False, default=10.0)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    members = db.relationship(
        "GroupMember", back_populates="group", cascade="all, delete-orphan"
    )


class GroupMember(db.Model):
    __tablename__ = "group_members"
    __table_args__ = (db.UniqueConstraint("group_id", "user_id", name="uq_group_member"),)

    id = db.Column(db.Integer, primary_key=True)
    group_id = db.Column(
        db.Integer, db.ForeignKey("study_groups.id", ondelete="CASCADE"), nullable=False
    )
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    joined_at = db.Column(db.DateTime(timezone=True), default=_now)

    group = db.relationship("StudyGroup", back_populates="members")
    user = db.relationship("User", back_populates="group_memberships")


class TodoItem(db.Model):
    __tablename__ = "todo_items"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title = db.Column(db.String(300), nullable=False)
    completed = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), default=_now)

    user = db.relationship("User", back_populates="todos")

    def to_dict(self):
        return {
            "id": self.id,
            "title": self.title,
            "completed": self.completed,
        }
