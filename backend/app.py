import os
import threading
import time
from datetime import date

from flask import Flask, jsonify, send_from_directory
from flask_cors import CORS
from sqlalchemy import inspect, text as sa_text
from sqlalchemy.exc import OperationalError

from .config import Config
from .errors import register_error_handlers
from .extensions import SQLAlchemy  # noqa: F401  (kept for import symmetry)
from .models import db
from .routes.auth import auth_bp
from .routes.calendar import calendar_bp
from .routes.groups import groups_bp
from .routes.performance import performance_bp
from .routes.planner import planner_bp
from .routes.projects import projects_bp
from .routes.push import push_bp
from .routes.reminders import reminders_bp
from .routes.sessions import sessions_bp
from .routes.tasks import tasks_bp
from .routes.todos import todos_bp

# Small additive schema changes for databases that were created by an older
# version. db.create_all() makes new tables but never adds new columns.
_COLUMN_UPGRADES = {
    "users": [
        ("timezone", "VARCHAR(64) NOT NULL DEFAULT ''"),
    ],
    "exams": [
        ("end_date", "DATE"),
    ],
    "calendar_tasks": [
        ("repeat", "VARCHAR(10) NOT NULL DEFAULT 'none'"),
        ("repeat_until", "DATE"),
    ],
    "notification_settings": [
        ("quiet_start", "VARCHAR(5) NOT NULL DEFAULT ''"),
        ("quiet_end", "VARCHAR(5) NOT NULL DEFAULT ''"),
    ],
    "study_sessions": [
        ("autosaved", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ],
}


# The React build. The Dockerfile copies it here, so one service can serve both
# the API and the pages. In local dev the folder may not exist (npm start is used).
_FRONTEND_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "study-planner", "build"
)


def _frontend_file(name):
    path = os.path.join(_FRONTEND_DIR, name)
    if os.path.isfile(path):
        return send_from_directory(_FRONTEND_DIR, name)
    return None


def ensure_columns():
    inspector = inspect(db.engine)
    with db.engine.begin() as conn:
        for table, columns in _COLUMN_UPGRADES.items():
            if not inspector.has_table(table):
                continue
            existing = {col["name"] for col in inspector.get_columns(table)}
            for name, ddl in columns:
                if name not in existing:
                    conn.execute(sa_text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))


def _cors_origins(app):
    raw = app.config.get("CORS_ORIGINS") or ""
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or "*"


def _create_schema(app, tries=30, delay=1.0):
    """Create tables and columns. Wait a little if the database is still starting."""
    for attempt in range(tries):
        try:
            db.create_all()
            ensure_columns()
            return
        except OperationalError:
            if attempt == tries - 1:
                raise
            if attempt == 0:
                app.logger.warning("Database is not ready. Waiting up to %.0f seconds.", tries * delay)
            time.sleep(delay)


def create_app(config_object=Config):
    # No default Flask static folder: /static/... must come from the React build,
    # served by the frontend route below.
    app = Flask(__name__, static_folder=None)
    app.config.from_object(config_object)
    if app.config.get("APP_ENV") == "production":
        if app.config.get("SECRET_KEY") in (None, "", Config.DEFAULT_SECRET_KEY):
            raise RuntimeError(
                "SECRET_KEY must be set to a strong private value when APP_ENV=production"
            )
    CORS(app, resources={r"/api/*": {"origins": _cors_origins(app)}})
    db.init_app(app)
    register_error_handlers(app)

    app.register_blueprint(auth_bp)
    app.register_blueprint(planner_bp)
    app.register_blueprint(sessions_bp)
    app.register_blueprint(performance_bp)
    app.register_blueprint(tasks_bp)
    app.register_blueprint(projects_bp)
    app.register_blueprint(reminders_bp)
    app.register_blueprint(push_bp)
    app.register_blueprint(groups_bp)
    app.register_blueprint(calendar_bp)
    app.register_blueprint(todos_bp)

    @app.get("/")
    def home():
        page = _frontend_file("index.html")
        if page is not None:
            return page
        return jsonify({
            "message": "AdaptiveStudy API is running",
            "date": date.today().isoformat(),
            "features": [
                "Constraint-based scheduling",
                "Daily availability and timetable",
                "Spaced revision",
                "Adaptive recommendations",
                "Analytics dashboard",
                "Study session tracking with notes",
                "Calendar tasks",
                "Projects and project to-do lists",
                "Reminders by Web Push, in-app notification and email",
            ],
        })

    @app.get("/api/health")
    def health():
        try:
            db.session.execute(sa_text("SELECT 1"))
            database = "ok"
        except Exception:
            database = "error"
        status = 200 if database == "ok" else 503
        return jsonify({"status": "ok" if database == "ok" else "error", "database": database}), status

    @app.get("/<path:path>")
    def frontend(path):
        if path == "api" or path.startswith("api/"):
            return jsonify({"error": "Not found"}), 404
        page = _frontend_file(path)
        if page is not None:
            return page
        index = _frontend_file("index.html")
        if index is not None:
            return index
        return jsonify({"error": "Not found"}), 404

    with app.app_context():
        _create_schema(app)

    return app


app = create_app()


def _reminder_delivery_loop(application):
    from .services.reminders import run_reminder_delivery

    interval = float(os.environ.get("REMINDER_INTERVAL_SECONDS", "30"))
    while True:
        time.sleep(interval)
        try:
            with application.app_context():
                result = run_reminder_delivery()
                if (result["push"].get("sent") or result["push"].get("failed")
                        or result["email"].get("sent") or result["email"].get("failed")):
                    application.logger.info("Reminder delivery run: %s", result)
        except Exception:
            application.logger.exception("Reminder delivery loop failed")


def start_reminder_loop(application):
    """Start the background worker that sends due pushes and emails."""
    if os.environ.get("REMINDER_LOOP", "1") != "1":
        return None
    from .services.email import email_configured
    from .services.push import push_configured

    with application.app_context():
        if not (email_configured() or push_configured()):
            return None
    thread = threading.Thread(
        target=_reminder_delivery_loop, args=(application,),
        daemon=True, name="reminder-delivery-loop",
    )
    thread.start()
    return thread


if __name__ == "__main__":
    debug = os.environ.get("FLASK_DEBUG", "1") != "0"
    # In debug mode Flask starts a reloader parent and a child. Only the child
    # (WERKZEUG_RUN_MAIN=true) should run the reminder worker.
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true" or not debug:
        start_reminder_loop(app)
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    app.run(debug=debug, host=host, port=port)
