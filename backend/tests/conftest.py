import os
import sys
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from backend.app import create_app  # noqa: E402
from backend.config import TestConfig  # noqa: E402
from backend.models import db  # noqa: E402


@pytest.fixture()
def app():
    application = create_app(TestConfig)
    with application.app_context():
        db.drop_all()
        db.create_all()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def auth(client):
    response = client.post("/api/auth/register", json={
        "name": "Test Student",
        "email": "test@example.com",
        "password": "secret123",
    })
    assert response.status_code == 201, response.get_json()
    return {"Authorization": f"Bearer {response.get_json()['token']}"}


@pytest.fixture()
def future_date():
    return (date.today() + timedelta(days=10)).isoformat()
