from functools import wraps

from flask import current_app, g, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from .errors import ApiError
from .models import User, db


def make_token(user_id):
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"]).dumps({"uid": user_id})


def user_from_request():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    token = header[7:].strip()
    try:
        payload = URLSafeTimedSerializer(current_app.config["SECRET_KEY"]).loads(
            token, max_age=current_app.config["TOKEN_MAX_AGE"]
        )
    except (BadSignature, SignatureExpired):
        return None
    return db.session.get(User, payload.get("uid"))


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        user = user_from_request()
        if user is None:
            raise ApiError("Login required", 401)
        g.user = user
        return view(*args, **kwargs)

    return wrapper
