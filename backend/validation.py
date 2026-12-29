"""Small input validation helpers shared by the routes."""

from datetime import date
from zoneinfo import ZoneInfo

from flask import request

from .errors import ApiError


def get_json():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Request body must be a JSON object")
    return data


def require_fields(data, fields):
    missing = [field for field in fields if data.get(field) in (None, "")]
    if missing:
        raise ApiError(
            "Missing required field(s): " + ", ".join(missing),
            details={"missing": missing},
        )


def text(value, name, max_length=200, required=True):
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise ApiError(f"'{name}' must not be empty")
        return ""
    if not isinstance(value, str):
        raise ApiError(f"'{name}' must be text")
    value = value.strip()
    if len(value) > max_length:
        raise ApiError(f"'{name}' must be at most {max_length} characters")
    return value


def number(value, name, minimum=None, maximum=None, required=True):
    if value is None or value == "":
        if required:
            raise ApiError(f"'{name}' is required")
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        try:
            value = float(value)
        except (TypeError, ValueError):
            raise ApiError(f"'{name}' must be a number")
    value = float(value)
    if minimum is not None and value < minimum:
        raise ApiError(f"'{name}' must be at least {minimum}")
    if maximum is not None and value > maximum:
        raise ApiError(f"'{name}' must be at most {maximum}")
    return value


def integer(value, name, minimum=None, maximum=None, required=True):
    result = number(value, name, minimum, maximum, required=required)
    if result is None:
        return None
    if not float(result).is_integer():
        raise ApiError(f"'{name}' must be a whole number")
    return int(result)


def iso_date(value, name, allow_past=False):
    if not isinstance(value, str):
        raise ApiError(f"'{name}' must be a date in YYYY-MM-DD format")
    try:
        parsed = date.fromisoformat(value[:10])
    except ValueError:
        raise ApiError(f"'{name}' must be a date in YYYY-MM-DD format")
    if not allow_past and parsed < date.today():
        raise ApiError(f"'{name}' must be today or a future date")
    return parsed


def hhmm(value, name):
    if not isinstance(value, str):
        raise ApiError(f"'{name}' must be a time in HH:MM format")
    parts = value.split(":")
    if len(parts) != 2 or not all(p.isdigit() for p in parts):
        raise ApiError(f"'{name}' must be a time in HH:MM format")
    hours, minutes = int(parts[0]), int(parts[1])
    if not (0 <= hours <= 23 and 0 <= minutes <= 59):
        raise ApiError(f"'{name}' must be a time in HH:MM format")
    return f"{hours:02d}:{minutes:02d}"


def timezone_name(value, name="timezone", required=False):
    if value in (None, ""):
        if required:
            raise ApiError(f"'{name}' is required")
        return ""
    if not isinstance(value, str):
        raise ApiError(f"'{name}' must be a time zone name")
    value = value.strip()
    if len(value) > 64:
        raise ApiError(f"'{name}' is too long")
    try:
        ZoneInfo(value)
    except Exception:
        raise ApiError(f"'{name}' is not a valid time zone")
    return value
