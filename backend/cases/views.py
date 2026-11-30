from datetime import timedelta

from django.db import connection, transaction
from django.db.models import Avg, Count, DurationField, ExpressionWrapper, F, Q
from django.db.models.functions import TruncDate
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AuditEvent, Incident, User
from .permissions import IsAdministrator, visible_incidents
from .serializers import (
    AssignSerializer, AuditSerializer, ClaimSerializer, CommentInputSerializer, CommentSerializer,
    IncidentCreateSerializer, IncidentSerializer, IncidentUpdateSerializer, PersonSerializer,
    TransitionSerializer, UserSerializer, UserUpdateSerializer,
)
from .services import assign_incident, audit, locked_incident, transition_incident, update_incident


@require_GET
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        return JsonResponse({"status": "ok", "database": "connected"})
    except Exception:
        return JsonResponse({"status": "unavailable"}, status=503)


class IncidentViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = IncidentSerializer
    queryset = Incident.objects.all()
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Incident.objects.none()
        qs = visible_incidents(self.request.user, Incident.objects.select_related("reporter", "assignee"))
        params = self.request.query_params
        # Filters affect lists only; object access always comes from the visibility scope.
        if self.action != "list":
            return qs
        for field, choices in [("status", Incident.Status.values), ("priority", Incident.Priority.values), ("category", Incident.Category.values)]:
            value = params.get(field)
            if value:
                if value not in choices:
                    raise ValidationError({field: "Choose a valid filter."})
                qs = qs.filter(**{field: value})
        search = params.get("search", "").strip()[:200]
        if search:
            predicate = Q(title__icontains=search) | Q(description__icontains=search) | Q(service__icontains=search)
            reference = search.upper().removeprefix("CF-")
            if reference.isdigit():
                predicate |= Q(id=int(reference))
            qs = qs.filter(predicate)
        if params.get("scope") == "mine":
            qs = qs.filter(assignee=self.request.user) if self.request.user.role != "reporter" else qs.filter(reporter=self.request.user)
        elif params.get("scope") == "unassigned":
            qs = qs.filter(assignee__isnull=True)
        elif params.get("scope") not in (None, "", "all"):
            raise ValidationError({"scope": "Choose a valid scope."})
        ordering = params.get("ordering", "-created_at")
        if ordering not in ["created_at", "-created_at", "updated_at", "-updated_at", "title"]:
            raise ValidationError({"ordering": "Choose a valid ordering."})
        return qs.order_by(ordering, "-id")

    @extend_schema(request=IncidentCreateSerializer, responses={201: IncidentSerializer})
    @transaction.atomic
    def create(self, request):
        serializer = IncidentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        incident = serializer.save(reporter=request.user)
        audit(request.user, "incident.created", incident, {"title": incident.title, "priority": incident.priority})
        return Response(self.get_serializer(incident).data, status=201)

    @extend_schema(request=IncidentUpdateSerializer, responses=IncidentSerializer)
    def partial_update(self, request, pk=None):
        serializer = IncidentUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if "version" not in serializer.validated_data:
            raise ValidationError({"version": "This field is required."})
        incident = update_incident(request.user, pk, dict(serializer.validated_data))
        return Response(self.get_serializer(incident).data)

    @extend_schema(request=TransitionSerializer, responses=IncidentSerializer)
    @action(detail=True, methods=["post"])
    def transition(self, request, pk=None):
        serializer = TransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        incident = transition_incident(request.user, pk, serializer.validated_data)
        return Response(self.get_serializer(incident).data)

    @extend_schema(request=AssignSerializer, responses=IncidentSerializer)
    @action(detail=True, methods=["post"])
    def assign(self, request, pk=None):
        serializer = AssignSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        incident = assign_incident(request.user, pk, serializer.validated_data)
        return Response(self.get_serializer(incident).data)

    @extend_schema(request=ClaimSerializer, responses=IncidentSerializer)
    @action(detail=True, methods=["post"])
    def claim(self, request, pk=None):
        serializer = ClaimSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        incident = assign_incident(request.user, pk, serializer.validated_data, claim=True)
        return Response(self.get_serializer(incident).data)

    @extend_schema(methods=["GET"], responses=CommentSerializer(many=True))
    @extend_schema(methods=["POST"], request=CommentInputSerializer, responses={201: CommentSerializer})
    @action(detail=True, methods=["get", "post"])
    def comments(self, request, pk=None):
        if request.method == "POST":
            serializer = CommentInputSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            with transaction.atomic():
                incident = locked_incident(request.user, pk)
                if incident.status == "closed":
                    raise ValidationError("Reopen this incident before adding comments.")
                comment = serializer.save(author=request.user, incident=incident)
                audit(request.user, "comment.created", incident, {"comment_id": comment.pk})
            return Response(CommentSerializer(comment).data, status=201)
        incident = self.get_object()
        qs = incident.comments.select_related("author").all()
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(CommentSerializer(page, many=True).data)

    @extend_schema(responses=AuditSerializer(many=True))
    @action(detail=True, methods=["get"], url_path="activity")
    def activity(self, request, pk=None):
        incident = self.get_object()
        page = self.paginate_queryset(incident.audit_events.select_related("actor", "incident"))
        return self.get_paginated_response(AuditSerializer(page, many=True).data)


class DashboardView(APIView):
    @extend_schema(responses={200: dict})
    def get(self, request):
        qs = visible_incidents(request.user, Incident.objects.all())
        active = qs.exclude(status__in=["resolved", "closed"])
        by_status = dict(qs.values_list("status").annotate(total=Count("id")))
        by_priority = dict(active.values_list("priority").annotate(total=Count("id")))
        today = timezone.localdate()
        start = today - timedelta(days=6)
        created = dict(qs.filter(created_at__date__gte=start).annotate(day=TruncDate("created_at")).values_list("day").annotate(total=Count("id")))
        resolved = dict(qs.filter(resolved_at__date__gte=start).annotate(day=TruncDate("resolved_at")).values_list("day").annotate(total=Count("id")))
        resolution = qs.filter(resolved_at__isnull=False).aggregate(value=Avg(ExpressionWrapper(F("resolved_at") - F("created_at"), output_field=DurationField())))["value"]
        activity = AuditEvent.objects.filter(incident__in=qs).select_related("actor", "incident")[:6]
        return Response({
            "total": qs.count(), "active": active.count(), "critical": active.filter(priority="critical").count(),
            "unassigned": active.filter(assignee__isnull=True).count(),
            "assigned_to_me": active.filter(assignee=request.user).count(),
            "resolved_this_week": qs.filter(resolved_at__date__gte=start).count(),
            "average_resolution_hours": round(resolution.total_seconds() / 3600, 1) if resolution else None,
            "by_status": {status: by_status.get(status, 0) for status in Incident.Status.values},
            "by_priority": {priority: by_priority.get(priority, 0) for priority in Incident.Priority.values},
            "trend": [{"date": (day := start + timedelta(days=i)).isoformat(), "created": created.get(day, 0), "resolved": resolved.get(day, 0)} for i in range(7)],
            "activity": AuditSerializer(activity, many=True).data,
        })


class AuditViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = AuditSerializer

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return AuditEvent.objects.none()
        qs = AuditEvent.objects.select_related("actor", "incident")
        if self.request.user.role != "admin":
            qs = qs.filter(incident__in=visible_incidents(self.request.user, Incident.objects.all()))
        return qs


class UserViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = UserSerializer
    permission_classes = [IsAdministrator]
    queryset = User.objects.order_by("display_name", "id")

    @extend_schema(request=UserUpdateSerializer, responses=UserSerializer)
    @transaction.atomic
    def partial_update(self, request, pk=None):
        serializer = UserUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # Lock the administrator set in a stable order to preserve at least one active admin.
        admins = list(User.objects.select_for_update().filter(role="admin", is_active=True).order_by("id"))
        from django.shortcuts import get_object_or_404
        target = get_object_or_404(User.objects.select_for_update(), pk=pk)
        data = serializer.validated_data
        new_role, new_active = data.get("role", target.role), data.get("is_active", target.is_active)
        if request.user.pk == target.pk and (new_role != "admin" or not new_active):
            raise ValidationError("Ask another administrator to change your own access.")
        if target.role == "admin" and target.is_active and (new_role != "admin" or not new_active) and len(admins) < 2:
            raise ValidationError("Keep at least one active administrator.")
        if (new_role == "reporter" or not new_active) and target.assigned_incidents.exclude(status="closed").exists():
            raise ValidationError("Reassign this user's non-closed incidents before changing access.")
        changes = {key: {"from": getattr(target, key), "to": value} for key, value in data.items() if getattr(target, key) != value}
        if changes:
            for key, value in data.items():
                setattr(target, key, value)
            target.save(update_fields=list(data))
            audit(request.user, "user.access_changed", changes={"user_id": target.pk, **changes})
        return Response(UserSerializer(target).data)


class AssigneesView(APIView):
    @extend_schema(responses=PersonSerializer(many=True))
    def get(self, request):
        if request.user.role not in ["admin", "responder"]:
            raise PermissionDenied()
        return Response(PersonSerializer(User.objects.filter(is_active=True, role__in=["admin", "responder"]).order_by("display_name"), many=True).data)
