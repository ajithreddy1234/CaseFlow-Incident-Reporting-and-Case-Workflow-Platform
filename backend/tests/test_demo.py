import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from cases.models import AuditEvent, Incident, User
from cases.services import TRANSITIONS

pytestmark = pytest.mark.django_db


def test_demo_seed_is_idempotent_and_uses_valid_workflow_history(settings, monkeypatch):
    settings.DEBUG = True
    monkeypatch.setenv("CASEFLOW_DEMO_PASSWORD", "CaseFlow-test-password-2026!")
    call_command("seed_demo")
    initial_count = AuditEvent.objects.count()
    call_command("seed_demo")
    assert Incident.objects.count() == 14
    assert User.objects.count() == 3
    assert AuditEvent.objects.count() == initial_count
    for event in AuditEvent.objects.filter(action="incident.transitioned"):
        change = event.changes["status"]
        assert change["to"] in TRANSITIONS[change["from"]]


def test_demo_seed_refuses_production(settings, monkeypatch):
    settings.DEBUG = False
    monkeypatch.setenv("CASEFLOW_DEMO_PASSWORD", "test-password")
    with pytest.raises(CommandError, match="only available"):
        call_command("seed_demo")


def test_demo_seed_requires_explicit_password(settings, monkeypatch):
    settings.DEBUG = True
    monkeypatch.delenv("CASEFLOW_DEMO_PASSWORD", raising=False)
    with pytest.raises(CommandError, match="CASEFLOW_DEMO_PASSWORD"):
        call_command("seed_demo")
