# AdaptiveStudy backend image.
# Build:  docker build -t adaptivestudy-api .
# Run:    docker run --env-file .env -p 5000:5000 adaptivestudy-api
FROM python:3.11-slim

WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend backend
COPY scripts scripts

ENV FLASK_DEBUG=0 \
    APP_ENV=production \
    HOST=0.0.0.0 \
    PORT=5000

EXPOSE 5000

CMD ["python", "-m", "backend.app"]
