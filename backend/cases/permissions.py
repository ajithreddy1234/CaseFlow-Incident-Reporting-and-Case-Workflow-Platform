from rest_framework.permissions import BasePermission

def visible_incidents(user, queryset):
    if user.role in ("admin", "responder"):
        return queryset
    return queryset.filter(reporter=user)

def can_manage(user, incident):
    return user.role == "admin" or (user.role == "responder" and incident.assignee_id == user.pk)

def can_edit(user, incident):
    return can_manage(user, incident) or (incident.reporter_id == user.pk and incident.status == "open")

class IsAdministrator(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role == "admin"
