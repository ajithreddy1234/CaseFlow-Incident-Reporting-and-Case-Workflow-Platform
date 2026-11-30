import pytest
from django.db import DatabaseError, connection, transaction

from cases.models import AuditEvent, Incident

pytestmark = pytest.mark.django_db


def url(incident, action=""):
    return f"/api/incidents/{incident.pk}/{action + '/' if action else ''}"


def test_reporter_scope_applies_to_list_detail_search_dashboard_and_audit(people, incident, as_user):
    hidden = Incident.objects.create(title="Other reporter private incident", description="Private description", reporter=people["other"])
    AuditEvent.objects.create(actor=people["other"], incident=hidden, action="incident.created")
    client = as_user(people["reporter"])
    assert client.get("/api/incidents/").data["count"] == 1
    assert client.get("/api/incidents/?search=private").data["count"] == 0
    assert client.get(url(hidden)).status_code == 404
    assert client.get(url(hidden, "comments")).status_code == 404
    assert client.get(url(hidden, "activity")).status_code == 404
    assert client.post(url(hidden, "comments"), {"body": "Unauthorized"}).status_code == 404
    assert client.patch(url(hidden), {"version": 1, "title": "Changed"}).status_code == 404
    assert client.get("/api/dashboard/").data["total"] == 1
    assert client.get("/api/audit/").data["count"] == 0


@pytest.mark.parametrize("role", ["admin", "responder"])
def test_staff_can_read_all_incidents(role, people, incident, as_user):
    Incident.objects.create(title="Other case", description="Description", reporter=people["other"])
    assert as_user(people[role]).get("/api/incidents/").data["count"] == 2


def test_create_validates_and_audits_without_privileged_fields(people, as_user):
    client = as_user(people["reporter"])
    data = {"title": "New service outage", "description": "The service is not reachable.", "priority": "high", "category": "application", "service": "API"}
    for extra in [{"reporter": people["other"].pk}, {"status": "closed"}, {"assignee_id": people["responder"].pk}]:
        assert client.post("/api/incidents/", {**data, **extra}).status_code == 400
    assert client.post("/api/incidents/", {**data, "title": "  "}).status_code == 400
    result = client.post("/api/incidents/", data)
    assert result.status_code == 201
    assert result.data["status"] == "open"
    assert result.data["reporter"]["id"] == people["reporter"].pk
    assert AuditEvent.objects.filter(incident_id=result.data["id"], action="incident.created").exists()


def test_update_is_validated_scoped_and_versioned(people, incident, as_user):
    client = as_user(people["reporter"])
    assert client.patch(url(incident), {"title": "New title"}).status_code == 400
    assert client.patch(url(incident), {"version": 1, "status": "closed"}).status_code == 400
    assert client.patch(url(incident), {"version": 1, "title": "Updated description"}).status_code == 200
    assert client.patch(url(incident), {"version": 1, "title": "Stale overwrite"}).status_code == 409
    incident.refresh_from_db()
    assert incident.title == "Updated description" and incident.version == 2
    event = AuditEvent.objects.get(incident=incident, action="incident.updated")
    assert event.changes["title"]["from"] == "Payments are unavailable"
    incident.status = "triaged"
    incident.save()
    assert client.patch(url(incident), {"version": 2, "title": "Reporter edit"}).status_code == 403


def test_responder_claim_and_assignment_authorization(people, incident, as_user):
    client = as_user(people["responder"])
    assert client.patch(url(incident), {"version": 1, "priority": "critical"}).status_code == 403
    assert client.post(url(incident, "assign"), {"version": 1, "assignee_id": people["responder"].pk}).status_code == 403
    assert client.post(url(incident, "claim"), {"version": 1}).status_code == 200
    assert client.post(url(incident, "claim"), {"version": 2}).status_code == 403
    assert client.patch(url(incident), {"version": 2, "priority": "critical"}).status_code == 200
    client = as_user(people["admin"])
    assert client.post(url(incident, "assign"), {"version": 3, "assignee_id": people["reporter"].pk}).status_code == 400


def test_complete_workflow_resolution_close_and_reopen(people, incident, as_user):
    client = as_user(people["admin"])
    result = client.post(url(incident, "assign"), {"version": 1, "assignee_id": people["responder"].pk})
    assert result.status_code == 200
    client = as_user(people["responder"])
    version = result.data["version"]
    for state in ["triaged", "in_progress", "resolved"]:
        result = client.post(url(incident, "transition"), {"version": version, "status": state, "note": "Rolled back deployment and confirmed recovery."})
        assert result.status_code == 200, result.data
        version = result.data["version"]
    assert result.data["resolved_at"] and result.data["resolution"]
    client = as_user(people["reporter"])
    result = client.post(url(incident, "transition"), {"version": version, "status": "closed"})
    assert result.status_code == 200 and result.data["closed_at"]
    assert client.post(url(incident, "comments"), {"body": "No more updates"}).status_code == 400
    assert client.post(url(incident, "transition"), {"version": result.data["version"], "status": "open", "note": "Issue returned"}).status_code == 403
    client = as_user(people["admin"])
    assert client.post(url(incident, "transition"), {"version": result.data["version"], "status": "open"}).status_code == 400
    result = client.post(url(incident, "transition"), {"version": result.data["version"], "status": "open", "note": "Issue returned"})
    assert result.status_code == 200
    assert result.data["resolved_at"] is None and result.data["resolution"] == "" and result.data["closed_at"] is None
    assert AuditEvent.objects.filter(incident=incident, action="incident.transitioned").count() == 5


@pytest.mark.parametrize("start,target", [("open", "in_progress"), ("open", "closed"), ("triaged", "resolved"), ("closed", "resolved"), ("resolved", "triaged")])
def test_invalid_state_transitions_are_atomic(start, target, people, incident, as_user):
    incident.status = start
    incident.save()
    response = as_user(people["admin"]).post(url(incident, "transition"), {"version": 1, "status": target, "note": "Note"})
    assert response.status_code == 400
    incident.refresh_from_db()
    assert incident.status == start and incident.version == 1
    assert AuditEvent.objects.count() == 0


def test_only_assigned_responder_can_transition(people, incident, as_user):
    assert as_user(people["responder"]).post(url(incident, "transition"), {"version": 1, "status": "triaged"}).status_code == 403
    assert as_user(people["reporter"]).post(url(incident, "transition"), {"version": 1, "status": "triaged"}).status_code == 403


def test_work_requires_assignee_and_resolution_note(people, incident, as_user):
    incident.status = "triaged"
    incident.save()
    client = as_user(people["admin"])
    assert client.post(url(incident, "transition"), {"version": 1, "status": "in_progress"}).status_code == 400
    incident.status = "in_progress"
    incident.assignee = people["responder"]
    incident.save()
    assert client.post(url(incident, "assign"), {"version": 1, "assignee_id": None}, format="json").status_code == 400
    assert client.post(url(incident, "transition"), {"version": 1, "status": "resolved", "note": "  "}).status_code == 400


def test_comments_append_and_cannot_be_overwritten(people, incident, as_user):
    client = as_user(people["reporter"])
    assert client.post(url(incident, "comments"), {"body": " "}).status_code == 400
    response = client.post(url(incident, "comments"), {"body": "Additional reproduction steps."})
    assert response.status_code == 201
    assert client.get(url(incident, "comments")).data["results"][0]["body"] == "Additional reproduction steps."
    assert client.patch(url(incident, "comments"), {"body": "Changed"}).status_code == 405
    assert AuditEvent.objects.get(action="comment.created").changes["comment_id"] == response.data["id"]


def test_search_filters_pagination_and_sort(people, incident, as_user):
    client = as_user(people["admin"])
    assert client.get(f"/api/incidents/?search={incident.reference}").data["count"] == 1
    assert client.get("/api/incidents/?search=payments&priority=high&status=open").data["count"] == 1
    assert client.get("/api/incidents/?priority=low").data["count"] == 0
    for query in ["priority=urgent", "status=unknown", "category=no", "ordering=password", "scope=unknown"]:
        assert client.get(f"/api/incidents/?{query}").status_code == 400
    assert client.get("/api/incidents/?page=999").status_code == 404
    assert client.get("/api/incidents/?scope=unassigned&ordering=title&page_size=1").data["count"] == 1
    assert client.get("/api/incidents/?scope=mine").data["count"] == 0


def test_incidents_cannot_be_deleted(people, incident, as_user):
    assert as_user(people["admin"]).delete(url(incident)).status_code == 405


def test_audit_events_are_read_only_at_api_and_database(people, incident, as_user):
    event = AuditEvent.objects.create(actor=people["admin"], incident=incident, action="incident.created")
    client = as_user(people["admin"])
    assert client.post("/api/audit/", {"action": "forged"}).status_code == 405
    with pytest.raises(ValueError):
        event.save()
    with pytest.raises(ValueError):
        event.delete()
    if connection.vendor == "postgresql":
        with pytest.raises(DatabaseError), transaction.atomic():
            AuditEvent.objects.filter(pk=event.pk).update(action="forged")
        with pytest.raises(DatabaseError), transaction.atomic():
            AuditEvent.objects.filter(pk=event.pk).delete()


def test_dashboard_counts_and_empty_state(people, incident, as_user):
    data = as_user(people["admin"]).get("/api/dashboard/").data
    assert data["active"] == 1 and data["by_status"]["open"] == 1 and len(data["trend"]) == 7
    assert data["average_resolution_hours"] is None
    data = as_user(people["other"]).get("/api/dashboard/").data
    assert data["total"] == 0 and data["activity"] == []


def test_team_access_management_and_audit(people, incident, as_user):
    assert as_user(people["reporter"]).get("/api/users/").status_code == 403
    assert as_user(people["responder"]).patch(f"/api/users/{people['other'].pk}/", {"role": "admin"}).status_code == 403
    client = as_user(people["admin"])
    assert client.patch(f"/api/users/{people['admin'].pk}/", {"role": "reporter"}).status_code == 400
    assert client.patch(f"/api/users/{people['other'].pk}/", {"role": "responder"}).status_code == 200
    assert AuditEvent.objects.filter(action="user.access_changed").exists()
    incident.assignee = people["responder"]
    incident.save()
    assert client.patch(f"/api/users/{people['responder'].pk}/", {"is_active": False}, format="json").status_code == 400
    assert client.patch(f"/api/users/{people['other'].pk}/", {"is_staff": True}).status_code == 400


def test_health_check(api):
    assert api.get("/api/health/").json() == {"status": "ok", "database": "connected"}
