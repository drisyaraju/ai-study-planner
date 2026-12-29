"""Send Web Push notifications with VAPID keys (pywebpush).

VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY come from the backend environment.
Run scripts/generate_vapid_keys.py to create a pair.
"""

import json

from flask import current_app


class PushNotConfigured(Exception):
    pass


class PushExpired(Exception):
    pass


class PushSendError(Exception):
    pass


def push_configured():
    try:
        return bool(
            current_app.config.get("VAPID_PUBLIC_KEY")
            and current_app.config.get("VAPID_PRIVATE_KEY")
        )
    except RuntimeError:
        return False


def public_key():
    return current_app.config.get("VAPID_PUBLIC_KEY") or ""


def _load_vapid(private_key):
    from py_vapid import Vapid02

    return Vapid02.from_string(private_key)


def _send(subscription_info, payload, private_key, subject):
    """Low-level send. Tests replace this function."""
    from pywebpush import webpush

    vapid = _load_vapid(private_key)
    return webpush(
        subscription_info=subscription_info,
        data=json.dumps(payload),
        vapid_private_key=vapid,
        vapid_claims={"sub": subject},
        ttl=3600,
        timeout=10,
    )


def send_push(subscription, payload):
    """Send one payload to one PushSubscription row.

    Raises PushNotConfigured, PushExpired (404/410) or PushSendError.
    """
    private_key = current_app.config.get("VAPID_PRIVATE_KEY") or ""
    public = current_app.config.get("VAPID_PUBLIC_KEY") or ""
    if not private_key or not public:
        raise PushNotConfigured("Web Push is not configured")
    subject = current_app.config.get("VAPID_SUBJECT") or "mailto:admin@example.com"
    info = {
        "endpoint": subscription.endpoint,
        "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
    }
    try:
        return _send(info, payload, private_key, subject)
    except PushNotConfigured:
        raise
    except Exception as exc:
        response = getattr(exc, "response", None)
        status = getattr(response, "status_code", None)
        if status in (404, 410):
            raise PushExpired(f"Subscription is no longer valid ({status})")
        raise PushSendError(f"Push service error: {exc}")
