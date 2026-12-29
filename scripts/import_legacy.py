"""Import legacy performance_data.json sessions into PostgreSQL for one user.

Usage (from the project root):
    .venv/Scripts/python.exe scripts/import_legacy.py you@example.com
"""

import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.app import create_app  # noqa: E402
from backend.models import StudySession, User, db  # noqa: E402


def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/import_legacy.py <email> [path/to/performance_data.json]")
        sys.exit(1)
    email = sys.argv[1].strip().lower()
    path = sys.argv[2] if len(sys.argv) > 2 else "performance_data.json"
    if not os.path.exists(path):
        print(f"No legacy file found at {path}")
        sys.exit(1)

    with open(path, "r", encoding="utf-8") as file:
        legacy = json.load(file)

    app = create_app()
    with app.app_context():
        user = User.query.filter_by(email=email).first()
        if user is None:
            print(f"No user with email {email}. Register in the app first.")
            sys.exit(1)

        imported = 0
        for raw in legacy.get("sessions", []):
            StudySession(
                user_id=user.id,
                subject=raw.get("subject", "Unknown"),
                exam=raw.get("exam", ""),
                date=date.fromisoformat(raw.get("date", date.today().isoformat())),
                planned_hours=float(raw.get("planned_hours", 0) or 0),
                completed_hours=float(raw.get("completed_hours", 0) or 0),
                self_rating=int(raw.get("self_rating", 3) or 3),
                session_type=raw.get("session_type", "study"),
                completion_rate=float(raw.get("completion_rate", 0) or 0),
                points_earned=int(raw.get("points_earned", 0) or 0),
                points_breakdown=raw.get("points_breakdown") or [],
            )
            db.session.add(StudySession)
            imported += 1
        db.session.commit()
        print(f"Imported {imported} session(s) for {email}.")


if __name__ == "__main__":
    main()
