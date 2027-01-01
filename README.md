# AdaptiveStudy

An adaptive, data-driven study planning and performance analytics platform.

- **Backend:** Flask REST API + SQLAlchemy + PostgreSQL (`backend/`)
- **Frontend:** React + Recharts (`study-planner/`)

## Features

- **Constraint-based scheduling:** daily availability, class timetable, rest ratio, 2.5h per-subject cap, total daily cap, crash mode (≤ 3 days), revision buffer, spaced reviews (1/3/7 days), subject prerequisites, topic importance.
- **Mood adjustment for today only** (tired 60% / normal 100% / focused 130%). The rest of the plan is unchanged.
- **Adaptive learning:** weak-topic detection from ratings and notes, learning trends, adaptive weights, realistic hour targets (lowered when completion is low), consistency analysis, personalized daily hour prediction.
- **Calendar tasks:** week and month calendar where each user can add, edit, complete and delete daily tasks (title, date, optional start/end time, category, notes).
- **Projects:** a Projects tab to track projects (name, description, status, due date, color) with a per-project to-do list, progress bars and status filters.
- **Reminders:** optional per-user reminders (bell button in the header). Browser reminders use Web Push (`public/sw.js` service worker + VAPID keys), so they arrive even when the app is closed; while the app is open they also show an in-app message. Email reminders are sent through Resend. Rules: timed tasks (before they start), tasks due today or overdue, project to-dos due today or overdue, projects due today or tomorrow, today's study plan, revision reviews, and exams tomorrow. Each reminder is delivered only once per channel, so push and the open-app check do not repeat the same reminder.
- **Session tracking:** Pomodoro timer started from a planned task, pause/resume, actual duration, self-rating, study notes, missed-session rescheduling.
- **Analytics:** weekly/monthly trends, planned vs actual, most productive days, subject completion rates, weak subjects with trends, exam preparation progress.
- **UX:** dashboard, planner, calendar, projects, focus, analytics pages, dark/light mode, responsive layout, empty/loading/error states.
- **Auth:** register/login with token; each user has their own data. Password reset by email. Each user has a time zone, so reminders fire at the right local hour.
- **Reminder controls:** quiet hours, snooze and mark-done buttons, and a list of push devices to remove.
- **Repeating tasks:** daily or weekly tasks that make the next copy when you complete them.
- **Phone calendar:** a private .ics link to subscribe to tasks and exams from a phone calendar.
- **To-do list:** a simple list for future things you want to do. Add, tick off, and remove items. No dates needed.
- **Study groups:** create or join a group with an invite code and compare weekly hours and streaks.
- **Installable app:** web manifest and a service worker that cache the app so it opens offline.
- **First-run onboarding:** a 3-step wizard (exam, free hours, build plan) for new users.
- **Health check:** `GET /api/health` reports API and database status.

## Local setup

### 1. PostgreSQL

The project expects a local PostgreSQL server. Example connection (`.env`):

```
DATABASE_URL=postgresql+psycopg://postgres:postgres@127.0.0.1:5432/study_planner
SECRET_KEY=change-this-in-production
```

Create the databases:

```bash
createdb -U postgres study_planner
createdb -U postgres study_planner_test
```

If PostgreSQL is installed for one user (no Windows service), start it with:

```bash
.venv/Scripts/python.exe scripts/start_postgres.py
```

The script starts the server only when it is not already running. It looks in `~/.local/pgsql/pgsql/bin`, `~/.local/pgdata` and `~/.local/pg.log`. Set `PG_BIN`, `PG_DATA` and `PG_LOG` to change those paths. On this machine, the Windows logon task `AdaptiveStudy PostgreSQL` runs it at every logon. The backend waits up to 30 seconds for the database at startup.

### 2. Backend

```bash
py -3 -m venv .venv
.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
.venv/Scripts/python.exe -m backend.app
```

API runs at `http://127.0.0.1:5000`. Tables are created automatically on start.

Run tests (uses `study_planner_test`, or set `TEST_DATABASE_URL` to change it):

```bash
.venv/Scripts/python.exe -m pytest backend/tests -q
```

Import old JSON sessions (optional):

```bash
.venv/Scripts/python.exe scripts/import_legacy.py you@example.com performance_data.json
```

### 3. Frontend

```bash
cd study-planner
npm install
npm start
```

App runs at `http://localhost:3000`. Set `REACT_APP_API_URL` to change the API address (default `http://127.0.0.1:5000/api`).

### 4. Email reminders (optional)

Email reminders use [Resend](https://resend.com). Create an API key at `https://resend.com/api-keys` and add it to `.env`:

```
RESEND_API_KEY=re_...
REMINDER_EMAIL_FROM=AdaptiveStudy <onboarding@resend.dev>
```

Restart the backend. While it runs, a background worker sends due reminder emails every 30 seconds. For production, or to send from cron / Windows Task Scheduler, run the worker script instead:

```bash
.venv/Scripts/python.exe scripts/send_reminders.py          # send due emails once
.venv/Scripts/python.exe scripts/send_reminders.py --loop   # keep running
```

Without `RESEND_API_KEY`, email reminders stay off and the Reminders popup shows a note. Browser reminders work without any key.

### 5. Web Push reminders (optional)

Web Push sends browser reminders even when the app is closed. It needs a VAPID key pair. Generate one:

```bash
.venv/Scripts/python.exe scripts/generate_vapid_keys.py
```

Copy the three printed lines into `.env` (keep `VAPID_PRIVATE_KEY` secret), then restart the backend:

```
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:you@example.com
```

Web Push needs HTTPS in production (`http://localhost` and `http://127.0.0.1` also work for local tests). Turn on **Browser reminders** in the bell popup and allow notifications. The app registers `/sw.js` and stores the browser subscription with `POST /api/push/subscribe`. The same background worker sends due pushes every 30 seconds (`scripts/send_reminders.py` works too). If a subscription is expired (404/410), the worker removes it.

Without VAPID keys, Web Push stays off. Reminders then show inside the app only while it is open. If you change the VAPID keys, existing browsers must turn browser reminders off and on again.

## API overview

| Area | Routes |
| --- | --- |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PUT /api/auth/theme`, `PUT /api/auth/timezone`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` |
| Health | `GET /api/health` |
| Exams | `GET/POST /api/exams`, `PUT/DELETE /api/exams/<id>` |
| Availability | `GET/PUT /api/availability` |
| Timetable | `GET/POST /api/timetable`, `DELETE /api/timetable/<id>` |
| Plan | `POST /api/plan/generate`, `GET /api/plan/current`, `POST /api/plan/reschedule` |
| Calendar tasks | `GET /api/tasks`, `POST /api/tasks`, `PUT/DELETE /api/tasks/<id>` |
| Projects | `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/<id>`, `POST /api/projects/<id>/todos`, `PUT/DELETE /api/projects/<id>/todos/<todo_id>` |
| Reminders | `GET/PUT /api/reminders/settings`, `GET /api/reminders/due`, `POST /api/reminders/snooze`, `POST /api/reminders/done`, `POST /api/reminders/test-email` |
| Web Push | `GET /api/push/public-key`, `POST/DELETE /api/push/subscribe`, `GET /api/push/subscriptions`, `DELETE /api/push/subscriptions/<id>`, `POST /api/push/test` |
| Calendar feed | `GET /api/calendar/link`, `GET /api/calendar/ics?token=...` |
| To-do list | `GET/POST /api/todos`, `PUT/DELETE /api/todos/<id>` |
| Study groups | `GET/POST /api/groups`, `POST /api/groups/join`, `POST /api/groups/<id>/leave`, `DELETE /api/groups/<id>` |
| Sessions | `GET/POST /api/sessions`, `PUT /api/sessions/<id>/note`, `DELETE /api/sessions/<id>` |
| Insights | `GET /api/dashboard`, `GET /api/analytics`, `GET /api/recommendations`, `POST /api/recommend` |

## Deployment

- **Docker:** `docker compose up --build` starts PostgreSQL and the API. Or build the API alone with `docker build -t adaptivestudy-api .`.
- **Security checks:** set `APP_ENV=production` so the API refuses the default `SECRET_KEY`. Set `CORS_ORIGINS` to your real frontend origin. Set `FRONTEND_URL` for password reset links.
- **Health check:** point your host at `GET /api/health`.
- **CI:** `.github/workflows/ci.yml` runs backend tests and frontend tests + build.
- **One-service deploy (Render):** the root `Dockerfile` builds the React app and puts it in the Python image. Flask serves the pages at `/` and the API at `/api`. The app calls `/api` on the same address, so no `REACT_APP_API_URL` or `CORS_ORIGINS` is needed.
  - Create a Render PostgreSQL database, then a Render Web Service from this repo with Runtime Docker, Dockerfile Path `Dockerfile`, Health Check Path `/api/health`.
  - Set `DATABASE_URL` (the Internal Database URL), `SECRET_KEY`, and `APP_ENV=production`.
  - Optional: `RESEND_API_KEY`, `REMINDER_EMAIL_FROM`, VAPID keys for reminders.
  - Open `https://<service>.onrender.com` to use the app.
  - **Reminders on the free tier (Cron Job):** a free web service sleeps after 15 idle minutes, and its reminder loop stops with it. On Render, create **New > Cron Job** from this repo (branch `main`) with these settings:
    - Runtime: **Python 3** (native) - Name: `adaptivestudy-reminders` - Region: same as the web service and database.
    - Build Command: `pip install -r backend/requirements.txt`
    - Command: `python scripts/send_reminders.py` (one run, then it exits)
    - Schedule: `*/5 * * * *` (every 5 minutes, UTC). This keeps reminder delays short. Each run lasts a few seconds, so the cost stays near the $1 minimum.
    - Instance type: the smallest (0.5 CPU, 512 MB). Cron Jobs have no free tier: they cost $1/month minimum, billed per second.
    - Environment variables (copy from the web service): `PYTHON_VERSION=3.11.9`, `DATABASE_URL` (Internal Database URL), `SECRET_KEY`, `APP_ENV=production`, `RESEND_API_KEY`, `REMINDER_EMAIL_FROM`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
    - On the web service, set `REMINDER_LOOP=0` so only the Cron Job sends push and email. In-app reminders still work while the app is open.
    - Click **Trigger Run** once. The log shows `push: configured=... sent=... | email: configured=... sent=...` and the run exits with code 0.
- **Two-service deploy (Render + Vercel):** set `REACT_APP_API_URL=https://<service>.onrender.com/api` on Vercel, and set `CORS_ORIGINS` and `FRONTEND_URL` on Render to the Vercel URL.
