from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import close_old_connections, connection, connections
from rest_framework.exceptions import APIException

from cases.models import AuditEvent, Incident, User
from cases.services import assign_incident


@pytest.mark.django_db(transaction=True)
def test_simultaneous_claims_have_one_winner():
    if connection.vendor != "postgresql":
        pytest.skip("Row-locking verification requires PostgreSQL")
    reporter = User.objects.create_user(email="report@example.com", display_name="Reporter")
    responders = [User.objects.create_user(email=f"respond{i}@example.com", display_name=f"Responder {i}", role="responder") for i in range(2)]
    incident = Incident.objects.create(title="Concurrent claim", description="Concurrent work must not overwrite assignment.", reporter=reporter)
    barrier = Barrier(2)

    def claim(user):
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            assign_incident(user, incident.pk, {"version": 1}, claim=True)
            return 200
        except APIException as exc:
            return exc.status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as executor:
        outcomes = list(executor.map(claim, responders))
    assert sorted(outcomes) == [200, 409]
    incident.refresh_from_db()
    assert incident.version == 2
    assert incident.assignee_id in [user.pk for user in responders]
    assert AuditEvent.objects.filter(incident=incident, action="incident.assigned").count() == 1
