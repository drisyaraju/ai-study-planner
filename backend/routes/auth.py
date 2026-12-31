import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, g, jsonify, request

from ..auth import login_required, make_token
from ..errors import ApiError
from ..models import PasswordReset, User, db
from ..services.email import EmailNotConfigured, EmailSendError, email_configured, send_email
from ..validation import get_json, require_fields, text, timezone_name

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _save_timezone(user, data):
    if "timezone" in data:
        user.timezone = timezone_name(data.get("timezone"))


@auth_bp.post("/register")
def register():
    data = get_json()
    require_fields(data, ["name", "email", "password"])
    name = text(data["name"], "name", 120)
    email = text(data["email"], "email", 255).lower()
    password = data["password"]
    if not isinstance(password, str) or len(password) < 6:
        raise ApiError("'password' must be at least 6 characters")
    if "@" not in email or "." not in email.split("@")[-1]:
        raise ApiError("'email' is not valid")
    if User.query.filter_by(email=email).first():
        raise ApiError("An account with this email already exists", 409)
    user = User(name=name, email=email)
    _save_timezone(user, data)
    user.set_password(password)
    db.session.add(user)
    db.session.commit()
    return jsonify({"token": make_token(user.id), "user": user.to_dict()}), 201


@auth_bp.post("/login")
def login():
    data = get_json()
    require_fields(data, ["email", "password"])
    email = str(data["email"]).strip().lower()
    user = User.query.filter_by(email=email).first()
    if user is None or not user.check_password(str(data["password"])):
        raise ApiError("Wrong email or password", 401)
    if "timezone" in data:
        _save_timezone(user, data)
        db.session.commit()
    return jsonify({"token": make_token(user.id), "user": user.to_dict()})


@auth_bp.get("/me")
@login_required
def me():
    return jsonify({"user": g.user.to_dict()})


@auth_bp.put("/theme")
@login_required
def set_theme():
    data = get_json()
    theme = data.get("theme", "dark")
    if theme not in ("dark", "light"):
        raise ApiError("'theme' must be 'dark' or 'light'")
    g.user.theme = theme
    db.session.commit()
    return jsonify({"user": g.user.to_dict()})


@auth_bp.put("/timezone")
@login_required
def set_timezone():
    data = get_json()
    if "timezone" not in data:
        raise ApiError("'timezone' is required")
    g.user.timezone = timezone_name(data.get("timezone"), "timezone", required=False)
    db.session.commit()
    return jsonify({"user": g.user.to_dict()})


@auth_bp.post("/forgot-password")
def forgot_password():
    data = get_json()
    require_fields(data, ["email"])
    email = str(data["email"]).strip().lower()
    if not email_configured():
        raise ApiError(
            "Email is not set up on the server yet. Add RESEND_API_KEY to the backend .env file.",
            400,
        )
    user = User.query.filter_by(email=email).first()
    # Always answer the same way so nobody can check which emails exist.
    message = "If an account exists for that email, a reset link is on its way."
    if user is not None:
        token = secrets.token_urlsafe(32)
        expires = datetime.now(timezone.utc) + timedelta(
            minutes=int(current_app.config.get("PASSWORD_RESET_MINUTES", 60))
        )
        db.session.add(PasswordReset(user_id=user.id, token_hash=_hash_token(token), expires_at=expires))
        db.session.commit()
        base = (current_app.config.get("FRONTEND_URL") or "").strip()
        if not base:
            base = request.host_url if current_app.config.get("APP_ENV") == "production" else "http://localhost:3000"
        link = f"{base.rstrip('/')}/?reset={token}"
        body = (
            f"Hi {user.name or 'there'},\n\n"
            "You asked to reset your AdaptiveStudy password.\n\n"
            f"Open this link to choose a new password:\n{link}\n\n"
            "The link works for one hour. If you did not ask for this, ignore this email.\n"
        )
        html = (
            "<div style='font-family:Arial,sans-serif;font-size:14px;color:#222;line-height:1.5'>"
            f"<p>Hi {user.name or 'there'},</p>"
            "<p>You asked to reset your AdaptiveStudy password.</p>"
            f"<p><a href='{link}'>Choose a new password</a></p>"
            "<p>The link works for one hour. If you did not ask for this, ignore this email.</p>"
            "</div>"
        )
        try:
            send_email(user.email, "Reset your AdaptiveStudy password", body, html)
        except EmailNotConfigured:
            raise ApiError("Email is not set up on the server yet.", 400)
        except EmailSendError:
            current_app.logger.exception("Could not send password reset email")
    return jsonify({"success": True, "message": message})


@auth_bp.post("/reset-password")
def reset_password():
    data = get_json()
    require_fields(data, ["token", "password"])
    token = data["token"]
    password = data["password"]
    if not isinstance(token, str):
        raise ApiError("'token' is not valid")
    if not isinstance(password, str) or len(password) < 6:
        raise ApiError("'password' must be at least 6 characters")
    row = PasswordReset.query.filter_by(token_hash=_hash_token(token)).first()
    now = datetime.now(timezone.utc)
    expires = row.expires_at if row else None
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if row is None or row.used_at is not None or expires is None or expires < now:
        raise ApiError("This reset link is invalid or has expired. Ask for a new one.", 400)
    user = db.session.get(User, row.user_id)
    if user is None:
        raise ApiError("This reset link is invalid or has expired. Ask for a new one.", 400)
    user.set_password(password)
    row.used_at = now
    # Old links stop working after a successful reset.
    PasswordReset.query.filter(
        PasswordReset.user_id == user.id, PasswordReset.id != row.id, PasswordReset.used_at.is_(None)
    ).update({"used_at": now})
    db.session.commit()
    return jsonify({"success": True, "message": "Your password is changed. You can log in now."})
