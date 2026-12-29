from flask import Blueprint, g, jsonify, request

from ..auth import login_required
from ..errors import ApiError
from ..models import PushSubscription, db
from ..services.push import (
    PushExpired, PushNotConfigured, PushSendError, public_key, push_configured, send_push,
)
from ..validation import get_json, text

push_bp = Blueprint("push", __name__, url_prefix="/api/push")


def _clean_subscription(data):
    sub = data.get("subscription") if isinstance(data.get("subscription"), dict) else data
    endpoint = sub.get("endpoint")
    if not isinstance(endpoint, str) or not endpoint.strip():
        raise ApiError("'endpoint' is required")
    endpoint = endpoint.strip()
    if not (endpoint.startswith("https://") or endpoint.startswith("http://")):
        raise ApiError("'endpoint' must be a valid URL")
    if len(endpoint) > 4000:
        raise ApiError("'endpoint' is too long")
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    p256dh = text(keys.get("p256dh"), "keys.p256dh", 255)
    auth = text(keys.get("auth"), "keys.auth", 255)
    return endpoint, p256dh, auth


@push_bp.get("/public-key")
@login_required
def get_public_key():
    configured = push_configured()
    return jsonify({"configured": configured, "public_key": public_key() if configured else ""})


@push_bp.post("/subscribe")
@login_required
def subscribe():
    data = get_json()
    endpoint, p256dh, auth = _clean_subscription(data)
    user_agent = (request.headers.get("User-Agent") or "")[:255]
    existing = PushSubscription.query.filter_by(endpoint=endpoint).first()
    if existing is None:
        existing = PushSubscription(
            user_id=g.user.id, endpoint=endpoint, p256dh=p256dh, auth=auth, user_agent=user_agent,
        )
        db.session.add(existing)
    else:
        # Same browser, new login or refreshed keys.
        existing.user_id = g.user.id
        existing.p256dh = p256dh
        existing.auth = auth
        existing.user_agent = user_agent
    db.session.commit()
    count = PushSubscription.query.filter_by(user_id=g.user.id).count()
    return jsonify({"success": True, "subscriptions": count})


@push_bp.delete("/subscribe")
@login_required
def unsubscribe():
    data = get_json()
    endpoint = data.get("endpoint")
    if not isinstance(endpoint, str) or not endpoint.strip():
        raise ApiError("'endpoint' is required")
    removed = PushSubscription.query.filter_by(
        user_id=g.user.id, endpoint=endpoint.strip(),
    ).delete()
    db.session.commit()
    return jsonify({"success": True, "removed": removed})


@push_bp.get("/subscriptions")
@login_required
def list_subscriptions():
    rows = (
        PushSubscription.query.filter_by(user_id=g.user.id)
        .order_by(PushSubscription.created_at.desc(), PushSubscription.id.desc())
        .all()
    )
    return jsonify({"subscriptions": [
        {
            "id": sub.id,
            "user_agent": sub.user_agent or "Unknown device",
            "created_at": sub.created_at.isoformat() if sub.created_at else None,
        }
        for sub in rows
    ]})


@push_bp.delete("/subscriptions/<int:sub_id>")
@login_required
def remove_subscription(sub_id):
    sub = PushSubscription.query.filter_by(id=sub_id, user_id=g.user.id).first()
    if sub is None:
        raise ApiError("Device not found", 404)
    db.session.delete(sub)
    db.session.commit()
    return jsonify({"success": True})


@push_bp.post("/test")
@login_required
def send_test_push():
    if not push_configured():
        raise ApiError(
            "Web Push is not set up on the server yet. Add VAPID_PUBLIC_KEY and "
            "VAPID_PRIVATE_KEY to the backend .env file, then restart the backend.",
            400,
        )
    subs = PushSubscription.query.filter_by(user_id=g.user.id).all()
    if not subs:
        raise ApiError(
            "This browser is not subscribed to push yet. Turn on browser reminders, "
            "allow notifications, then save.",
            400,
        )
    payload = {
        "title": "AdaptiveStudy test notification",
        "body": "Push reminders are working. You will get reminders even when the app is closed.",
        "tag": f"test-{g.user.id}",
        "url": "/",
    }
    sent = 0
    last_error = None
    for sub in list(subs):
        try:
            send_push(sub, payload)
            sent += 1
        except PushExpired:
            db.session.delete(sub)
            db.session.commit()
        except PushNotConfigured as exc:
            raise ApiError(str(exc), 400)
        except PushSendError as exc:
            last_error = str(exc)
    if sent == 0:
        raise ApiError(last_error or "Could not send a push notification. Refresh browser reminders and try again.", 502)
    return jsonify({"success": True, "sent": sent, "message": f"Test notification sent to {sent} device(s)."})
