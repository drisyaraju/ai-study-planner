"""Send transactional email with the Resend HTTP API.

Set RESEND_API_KEY in the backend environment to turn this on.
REMINDER_EMAIL_FROM is optional (defaults to Resend's test sender).
"""

import json
import urllib.error
import urllib.request

from flask import current_app

RESEND_ENDPOINT = "https://api.resend.com/emails"


class EmailNotConfigured(Exception):
    pass


class EmailSendError(Exception):
    pass


def email_configured():
    try:
        return bool(current_app.config.get("RESEND_API_KEY"))
    except RuntimeError:
        return False


def _post_json(url, payload, api_key, timeout=10):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            # Resend's firewall blocks the default Python-urllib user agent.
            "User-Agent": "AdaptiveStudy/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        body = response.read().decode("utf-8")
        return json.loads(body) if body else {}


def send_email(to_address, subject, text_body, html_body=None):
    api_key = current_app.config.get("RESEND_API_KEY") or ""
    if not api_key:
        raise EmailNotConfigured("Email service is not configured")
    sender = current_app.config.get("RESEND_EMAIL_FROM") or "AdaptiveStudy <onboarding@resend.dev>"
    payload = {
        "from": sender,
        "to": [to_address],
        "subject": subject,
        "text": text_body,
    }
    if html_body:
        payload["html"] = html_body
    try:
        return _post_json(RESEND_ENDPOINT, payload, api_key)
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8")[:300]
        except Exception:
            detail = ""
        raise EmailSendError(f"Email service returned {exc.code}. {detail}".strip())
    except EmailSendError:
        raise
    except Exception as exc:
        raise EmailSendError(f"Could not reach the email service: {exc}")
