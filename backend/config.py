import os

from dotenv import load_dotenv

load_dotenv()


class Config:
    _DATABASE_URL = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/study_planner",
    )
    # Render and other hosts give a URL without the psycopg driver name.
    # Add the driver so SQLAlchemy uses psycopg 3.
    if _DATABASE_URL.startswith("postgres://"):
        _DATABASE_URL = _DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
    elif _DATABASE_URL.startswith("postgresql://") and "+" not in _DATABASE_URL.split("://", 1)[0]:
        _DATABASE_URL = _DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)
    DATABASE_URL = _DATABASE_URL
    SQLALCHEMY_DATABASE_URI = DATABASE_URL
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    DEFAULT_SECRET_KEY = "dev-secret-change-me"
    SECRET_KEY = os.getenv("SECRET_KEY", DEFAULT_SECRET_KEY)
    TOKEN_MAX_AGE = 60 * 60 * 24 * 30  # 30 days
    # "production" turns on extra safety checks (for example the default secret key).
    APP_ENV = os.getenv("APP_ENV", "development")
    # Comma-separated list of browser origins allowed to call the API.
    CORS_ORIGINS = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:5000",
    )
    # Public address of the app, used in password reset links. Empty means:
    # the request address in production, or http://localhost:3000 in development.
    FRONTEND_URL = os.getenv("FRONTEND_URL", "")
    PASSWORD_RESET_MINUTES = 60
    # Email reminders (Resend). Empty key turns email reminders off.
    RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
    REMINDER_EMAIL_FROM = os.getenv("REMINDER_EMAIL_FROM", "AdaptiveStudy <onboarding@resend.dev>")
    # Web Push (VAPID). Empty keys turn push off. Use scripts/generate_vapid_keys.py.
    VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "")
    VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "")
    VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:admin@example.com")


class TestConfig(Config):
    TESTING = True
    APP_ENV = "development"
    DATABASE_URL = os.getenv(
        "TEST_DATABASE_URL",
        "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/study_planner_test",
    )
    SQLALCHEMY_DATABASE_URI = DATABASE_URL
