import pytest
from django.conf import settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from cases.models import User

pytestmark = pytest.mark.django_db


def csrf(client):
    client.get("/api/auth/csrf/")
    return {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value}


def login(client, email="reporter@example.com"):
    return client.post("/api/auth/login/", {"email": email, "password": "A-long-password-1984!"}, format="json", **csrf(client))


def test_csrf_required_for_cookie_auth(people):
    client = APIClient(enforce_csrf_checks=True)
    assert client.post("/api/auth/login/", {"email": people["reporter"].email, "password": "A-long-password-1984!"}).status_code == 403
    assert client.post("/api/auth/refresh/").status_code == 403
    assert client.post("/api/auth/logout/").status_code == 403
    assert client.post("/api/auth/register/", {}).status_code == 403
    assert login(client).status_code == 200


def test_login_refresh_rotation_replay_and_logout(people):
    client = APIClient(enforce_csrf_checks=True)
    response = login(client)
    assert response.status_code == 200
    assert "refresh" not in response.data
    cookie = response.cookies[settings.REFRESH_COOKIE]
    assert cookie["httponly"] and cookie["samesite"] == "Lax" and cookie["path"] == "/api/auth/"
    first_refresh = cookie.value
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
    assert client.get("/api/auth/me/").data["role"] == "reporter"
    response = client.post("/api/auth/refresh/", **csrf(client))
    assert response.status_code == 200
    next_refresh = client.cookies[settings.REFRESH_COOKIE].value
    assert next_refresh != first_refresh
    client.cookies[settings.REFRESH_COOKIE] = first_refresh
    assert client.post("/api/auth/refresh/", **csrf(client)).status_code == 401
    client.cookies[settings.REFRESH_COOKIE] = next_refresh
    assert client.post("/api/auth/logout/", **csrf(client)).status_code == 204
    client.cookies[settings.REFRESH_COOKIE] = next_refresh
    assert client.post("/api/auth/refresh/", **csrf(client)).status_code == 401


def test_deactivated_user_and_changed_password_cannot_refresh(people):
    client = APIClient()
    login(client)
    user = people["reporter"]
    user.is_active = False
    user.save()
    assert client.post("/api/auth/refresh/").status_code == 401
    user.is_active = True
    user.save()
    login(client)
    user.set_password("Another-long-password-1985!")
    user.save()
    assert client.post("/api/auth/refresh/").status_code == 401


def test_registration_is_reporter_only_and_password_validated(api):
    data = {"email": "new@example.com", "display_name": "New Person", "password": "Strong-new-password-2026!"}
    assert api.post("/api/auth/register/", {**data, "role": "admin"}, format="json").status_code == 400
    assert api.post("/api/auth/register/", {**data, "password": "short"}, format="json").status_code == 400
    response = api.post("/api/auth/register/", data, format="json")
    assert response.status_code == 201
    assert response.data["user"]["role"] == "reporter"
    assert "password" not in response.data["user"]
    assert api.post("/api/auth/register/", {**data, "email": "NEW@example.com"}, format="json").status_code == 400


def test_registration_can_be_disabled(api, settings):
    settings.ALLOW_REGISTRATION = False
    assert api.post("/api/auth/register/", {}).status_code == 403


def test_bad_credentials_and_invalid_jwt(people, api):
    response = api.post("/api/auth/login/", {"email": "reporter@example.com", "password": "wrong"})
    assert response.status_code == 401
    api.credentials(HTTP_AUTHORIZATION="Bearer corrupted.jwt.value")
    assert api.get("/api/incidents/").status_code == 401


def test_login_is_throttled(people, api):
    for _ in range(10):
        assert api.post("/api/auth/login/", {"email": "unknown@example.com", "password": "wrong"}).status_code == 401
    assert api.post("/api/auth/login/", {"email": "unknown@example.com", "password": "wrong"}).status_code == 429


def test_role_is_loaded_from_database_not_token(people, api):
    user = people["reporter"]
    access = AccessToken.for_user(user)
    access["role"] = "admin"
    api.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    assert api.get("/api/users/").status_code == 403


def test_unauthenticated_access_rejected(api):
    for path in ["/api/incidents/", "/api/dashboard/", "/api/audit/", "/api/users/", "/api/auth/me/"]:
        assert api.get(path).status_code == 401


def test_database_enforces_case_insensitive_email(people):
    from django.db import IntegrityError, transaction
    with pytest.raises(IntegrityError), transaction.atomic():
        User.objects.create(email="REPORTER@EXAMPLE.COM", display_name="Duplicate")
