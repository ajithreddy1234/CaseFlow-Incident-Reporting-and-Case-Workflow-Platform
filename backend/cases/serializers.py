from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import AuditEvent, Comment, Incident, User
from .permissions import can_edit, can_manage


class StrictInputMixin:
    def to_internal_value(self, data):
        if isinstance(data, dict):
            allowed = {name for name, field in self.fields.items() if not field.read_only}
            extra = set(data) - allowed
            if extra:
                raise serializers.ValidationError({key: "This field is not writable." for key in sorted(extra)})
        return super().to_internal_value(data)


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "email", "display_name", "role", "is_active"]
        read_only_fields = fields


class PersonSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "display_name", "role"]


class RegisterSerializer(StrictInputMixin, serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=128)
    class Meta:
        model = User
        fields = ["email", "display_name", "password"]

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account already exists with this email.")
        return value

    def validate(self, data):
        try:
            validate_password(data["password"], User(email=data["email"], display_name=data["display_name"]))
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": exc.messages}) from exc
        return data

    def create(self, validated_data):
        return User.objects.create_user(**validated_data)


class LoginSerializer(StrictInputMixin, serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(trim_whitespace=False, max_length=128)


class IncidentSerializer(serializers.ModelSerializer):
    reference = serializers.CharField(read_only=True)
    reporter = PersonSerializer(read_only=True)
    assignee = PersonSerializer(read_only=True)
    permissions = serializers.SerializerMethodField()
    allowed_transitions = serializers.SerializerMethodField()

    class Meta:
        model = Incident
        fields = ["id", "reference", "title", "description", "status", "priority", "category", "service",
                  "reporter", "assignee", "resolution", "version", "created_at", "updated_at", "resolved_at", "closed_at",
                  "permissions", "allowed_transitions"]
        read_only_fields = fields

    def get_permissions(self, obj) -> dict:
        user = self.context["request"].user
        return {"edit": can_edit(user, obj) and obj.status != "closed",
                "assign": user.role == "admin", "claim": user.role == "responder" and obj.assignee_id is None and obj.status != "closed",
                "comment": obj.status != "closed"}

    def get_allowed_transitions(self, obj) -> list[str]:
        from .services import allowed_transitions
        return allowed_transitions(self.context["request"].user, obj)


class IncidentCreateSerializer(StrictInputMixin, serializers.ModelSerializer):
    class Meta:
        model = Incident
        fields = ["title", "description", "priority", "category", "service"]


class IncidentUpdateSerializer(IncidentCreateSerializer):
    version = serializers.IntegerField(min_value=1)
    class Meta(IncidentCreateSerializer.Meta):
        fields = IncidentCreateSerializer.Meta.fields + ["version"]


class TransitionSerializer(StrictInputMixin, serializers.Serializer):
    status = serializers.ChoiceField(choices=Incident.Status.choices)
    version = serializers.IntegerField(min_value=1)
    note = serializers.CharField(max_length=5000, allow_blank=True, required=False, default="")


class AssignSerializer(StrictInputMixin, serializers.Serializer):
    assignee_id = serializers.IntegerField(allow_null=True)
    version = serializers.IntegerField(min_value=1)


class ClaimSerializer(StrictInputMixin, serializers.Serializer):
    version = serializers.IntegerField(min_value=1)


class CommentInputSerializer(StrictInputMixin, serializers.ModelSerializer):
    class Meta:
        model = Comment
        fields = ["body"]


class CommentSerializer(serializers.ModelSerializer):
    author = PersonSerializer(read_only=True)
    class Meta:
        model = Comment
        fields = ["id", "author", "body", "created_at"]


class AuditSerializer(serializers.ModelSerializer):
    actor = PersonSerializer(read_only=True)
    incident_reference = serializers.CharField(source="incident.reference", read_only=True, default=None)
    class Meta:
        model = AuditEvent
        fields = ["id", "actor", "incident", "incident_reference", "action", "changes", "created_at"]


class UserUpdateSerializer(StrictInputMixin, serializers.Serializer):
    role = serializers.ChoiceField(choices=User.Role.choices, required=False)
    is_active = serializers.BooleanField(required=False)
