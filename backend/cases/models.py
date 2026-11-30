from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models.functions import Lower


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("An email address is required.")
        user = self.model(email=email.strip().lower(), **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.update(is_staff=True, is_superuser=True, role="admin")
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    class Role(models.TextChoices):
        REPORTER = "reporter", "Reporter"
        RESPONDER = "responder", "Responder"
        ADMIN = "admin", "Administrator"

    username = None
    email = models.EmailField(unique=True)
    display_name = models.CharField(max_length=80)
    role = models.CharField(max_length=12, choices=Role.choices, default=Role.REPORTER)
    objects = UserManager()
    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["display_name"]

    class Meta:
        constraints = [models.UniqueConstraint(Lower("email"), name="unique_email_case_insensitive"),
                       models.CheckConstraint(condition=models.Q(role__in=["reporter", "responder", "admin"]), name="valid_user_role")]

    def __str__(self):
        return self.display_name or self.email


class Incident(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        TRIAGED = "triaged", "Triaged"
        IN_PROGRESS = "in_progress", "In progress"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"

    class Priority(models.TextChoices):
        CRITICAL = "critical", "Critical"
        HIGH = "high", "High"
        MEDIUM = "medium", "Medium"
        LOW = "low", "Low"

    class Category(models.TextChoices):
        APPLICATION = "application", "Application"
        INFRASTRUCTURE = "infrastructure", "Infrastructure"
        SECURITY = "security", "Security"
        ACCESS = "access", "Access"
        OTHER = "other", "Other"

    title = models.CharField(max_length=160)
    description = models.TextField(max_length=10000)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN, db_index=True)
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.MEDIUM, db_index=True)
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.APPLICATION)
    service = models.CharField(max_length=80, default="General")
    reporter = models.ForeignKey(User, on_delete=models.PROTECT, related_name="reported_incidents")
    assignee = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="assigned_incidents")
    resolution = models.TextField(max_length=5000, blank=True)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["reporter", "status"]), models.Index(fields=["assignee", "status"])]
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["open", "triaged", "in_progress", "resolved", "closed"]), name="valid_incident_status"),
            models.CheckConstraint(condition=models.Q(priority__in=["critical", "high", "medium", "low"]), name="valid_incident_priority"),
        ]

    @property
    def reference(self):
        return f"CF-{self.pk:04d}"


class Comment(models.Model):
    incident = models.ForeignKey(Incident, on_delete=models.PROTECT, related_name="comments")
    author = models.ForeignKey(User, on_delete=models.PROTECT)
    body = models.TextField(max_length=5000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]


class AuditEvent(models.Model):
    actor = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="audit_events")
    incident = models.ForeignKey(Incident, null=True, on_delete=models.PROTECT, related_name="audit_events")
    action = models.CharField(max_length=40)
    changes = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError("Audit events cannot be modified.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Audit events cannot be deleted.")
