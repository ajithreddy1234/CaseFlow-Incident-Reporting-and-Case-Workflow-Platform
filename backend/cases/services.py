from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from .exceptions import Conflict
from .models import AuditEvent, Incident, User
from .permissions import can_edit, can_manage, visible_incidents

TRANSITIONS = {
    "open": ["triaged"], "triaged": ["in_progress"], "in_progress": ["resolved"],
    "resolved": ["closed", "in_progress"], "closed": ["open"],
}

def allowed_transitions(user, incident):
    if incident.status == "closed":
        return ["open"] if user.role == "admin" else []
    if can_manage(user, incident):
        return TRANSITIONS[incident.status]
    if user.pk == incident.reporter_id and incident.status == "resolved":
        return ["closed"]
    return []


def audit(actor, action, incident=None, changes=None):
    return AuditEvent.objects.create(actor=actor, incident=incident, action=action, changes=changes or {})


def locked_incident(user, pk):
    from django.shortcuts import get_object_or_404
    # Lock only the incident row; nullable assignee joins cannot be locked in PostgreSQL.
    return get_object_or_404(visible_incidents(user, Incident.objects.select_for_update()), pk=pk)


def check_version(incident, version):
    if incident.version != version:
        raise Conflict()


def save_change(incident):
    incident.version += 1
    incident.save()


@transaction.atomic
def update_incident(user, pk, data):
    incident = locked_incident(user, pk)
    if not can_edit(user, incident) or incident.status == "closed":
        raise PermissionDenied("You cannot edit this incident.")
    check_version(incident, data.pop("version"))
    changes = {}
    for key, value in data.items():
        before = getattr(incident, key)
        if before != value:
            changes[key] = {"from": before, "to": value}
            setattr(incident, key, value)
    if changes:
        save_change(incident)
        audit(user, "incident.updated", incident, changes)
    return incident


@transaction.atomic
def transition_incident(user, pk, data):
    incident = locked_incident(user, pk)
    check_version(incident, data["version"])
    target, note = data["status"], data.get("note", "").strip()
    if target not in TRANSITIONS[incident.status]:
        raise ValidationError({"status": f"Cannot move from {incident.status} to {target}."})
    if target not in allowed_transitions(user, incident):
        raise PermissionDenied("You cannot make this transition.")
    if target == "in_progress" and not incident.assignee_id:
        raise ValidationError({"status": "Assign a responder before starting work."})
    if target in ("resolved", "open") and not note:
        raise ValidationError({"note": "A resolution or reopening note is required."})
    before = incident.status
    incident.status = target
    if target == "resolved":
        incident.resolution, incident.resolved_at = note, timezone.now()
    elif target == "closed":
        incident.closed_at = timezone.now()
    elif before in ("resolved", "closed"):
        incident.resolution, incident.resolved_at, incident.closed_at = "", None, None
    save_change(incident)
    audit(user, "incident.transitioned", incident, {"status": {"from": before, "to": target}, "note": note})
    return incident


@transaction.atomic
def assign_incident(user, pk, data, claim=False):
    incident = locked_incident(user, pk)
    check_version(incident, data["version"])
    if incident.status == "closed":
        raise ValidationError("Reopen this incident before changing its assignment.")
    if claim:
        if user.role != "responder" or incident.assignee_id is not None:
            raise PermissionDenied("Only responders can claim unassigned incidents.")
        assignee = user
    else:
        if user.role != "admin":
            raise PermissionDenied("Only administrators can assign incidents.")
        assignee_id = data["assignee_id"]
        assignee = User.objects.filter(pk=assignee_id, is_active=True, role__in=["admin", "responder"]).first() if assignee_id else None
        if assignee_id and not assignee:
            raise ValidationError({"assignee_id": "Choose an active responder or administrator."})
    if assignee is None and incident.status == "in_progress":
        raise ValidationError({"assignee_id": "An incident in progress must have an assignee."})
    before = incident.assignee_id
    incident.assignee = assignee
    if before != incident.assignee_id:
        save_change(incident)
        audit(user, "incident.assigned", incident, {"assignee": {"from": before, "to": incident.assignee_id}})
    return incident
