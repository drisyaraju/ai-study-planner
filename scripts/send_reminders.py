"""Send due reminders now (Web Push and email).

Use it once from cron / Windows Task Scheduler:

    .venv/Scripts/python.exe scripts/send_reminders.py

Or keep it running in a loop:

    .venv/Scripts/python.exe scripts/send_reminders.py --loop

The Flask dev server already runs this worker in the background when
RESEND_API_KEY or VAPID keys are set. Use this script for production or a
separate schedule.
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.app import create_app  # noqa: E402
from backend.services.reminders import run_reminder_delivery  # noqa: E402


def main():
    once = "--loop" not in sys.argv
    application = create_app()
    interval = float(os.environ.get("REMINDER_INTERVAL_SECONDS", "30"))
    while True:
        with application.app_context():
            result = run_reminder_delivery()
            push = result["push"]
            email = result["email"]
            print(
                f"push: configured={push['configured']} sent={push['sent']} "
                f"failed={push['failed']} removed={push['removed']} | "
                f"email: configured={email['configured']} sent={email['sent']} failed={email['failed']}"
            )
        if once:
            break
        time.sleep(interval)


if __name__ == "__main__":
    main()
