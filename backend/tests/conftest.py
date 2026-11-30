import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from cases.models import Incident, User


@pytest.fixture(autouse=True)
def fast_passwords(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    cache.clear()


@pytest.fixture
def people(db):
    return {role: User.objects.create_user(email=f"{role}@example.com", password="A-long-password-1984!", display_name=role.title(), role="reporter" if role == "other" else role)
            for role in ["admin", "responder", "reporter", "other"]}


@pytest.fixture
def incident(people):
    return Incident.objects.create(title="Payments are unavailable", description="Checkout requests time out after thirty seconds.", reporter=people["reporter"], priority="high")


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture
def as_user(api):
    def login(user):
        api.force_authenticate(user=user)
        return api
    return login
