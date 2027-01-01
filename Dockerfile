# AdaptiveStudy image: Flask API + PostgreSQL client + the built React app in one
# service. Build:  docker build -t adaptivestudy .
# Run:    docker run --env-file .env -p 5000:5000 adaptivestudy

# 1. Build the React frontend.
FROM node:20-slim AS frontend
WORKDIR /web
COPY study-planner/package.json study-planner/package-lock.json ./
# npm install also works when the lock file was made by a newer npm version.
RUN npm install --no-audit --no-fund
COPY study-planner/ ./
ENV CI=false
RUN npm run build

# 2. Backend image with the frontend build copied in.
FROM python:3.11-slim
WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend backend
COPY scripts scripts
COPY --from=frontend /web/build study-planner/build

ENV FLASK_DEBUG=0 \
    APP_ENV=production \
    HOST=0.0.0.0 \
    PORT=5000

EXPOSE 5000

CMD ["python", "-m", "backend.app"]
