import os
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from cases.models import Comment, Incident, User
from cases.services import audit


class Command(BaseCommand):
    help = "Create idempotent local demonstration accounts and incidents (DEBUG only)."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Demo data is only available with DJANGO_DEBUG=true.")
        password = os.getenv("CASEFLOW_DEMO_PASSWORD")
        if not password:
            raise CommandError("Set CASEFLOW_DEMO_PASSWORD before seeding.")
        people = [("admin", "Alex Morgan"), ("responder", "Jordan Lee"), ("reporter", "Sam Rivera")]
        users = {}
        for role, name in people:
            user, created = User.objects.get_or_create(email=f"{role}@caseflow.local", defaults={"display_name": name, "role": role})
            if created:
                user.set_password(password)
                user.save()
            users[role] = user
        samples = [
            ("Elevated latency on the payments API", "critical", "in_progress", "application", "Payments API", 1),
            ("Intermittent SSO login failures", "high", "triaged", "access", "Identity", 2),
            ("Database replica lag exceeding threshold", "high", "open", "infrastructure", "Database", 1),
            ("Webhook deliveries returning 502", "medium", "in_progress", "application", "Integrations", 3),
            ("Unusual sign-in activity detected", "critical", "triaged", "security", "Identity", 0),
            ("Dashboard export missing date range", "low", "open", "application", "Web app", 2),
            ("Container memory pressure in production", "high", "resolved", "infrastructure", "Compute", 4),
            ("Email notifications delayed", "medium", "resolved", "application", "Notifications", 5),
            ("New team member cannot access reports", "medium", "open", "access", "Web app", 0),
            ("Scheduled backup completed with warnings", "low", "closed", "infrastructure", "Database", 6),
            ("Search results intermittently stale", "medium", "in_progress", "application", "Search", 4),
            ("Certificate renewal alert", "low", "closed", "security", "Edge network", 5),
            ("Mobile navigation layout issue", "low", "open", "application", "Web app", 1),
            ("Increased error rate on file uploads", "high", "resolved", "application", "Storage", 3),
        ]
        now = timezone.now()
        for i, (title, priority, status, category, service, days) in enumerate(samples):
            incident, created = Incident.objects.get_or_create(title=title, reporter=users["reporter"], defaults={
                "description": f"The team observed an issue with {service.lower()}. {title}.\n\nImpact: affected users may experience degraded service.\n\nPlease investigate recent changes, check service logs, and share an update in this incident.",
                "priority": priority, "status": status, "category": category, "service": service,
                "assignee": users["responder"] if status != "open" else None,
                "resolution": "Verified the corrective change and confirmed service recovery." if status in ("resolved", "closed") else "",
                "resolved_at": now - timedelta(days=max(0, days-1)) if status in ("resolved", "closed") else None,
                "closed_at": now - timedelta(hours=2) if status == "closed" else None,
            })
            if not created:
                continue
            Incident.objects.filter(pk=incident.pk).update(created_at=now-timedelta(days=days, hours=i+1))
            audit(users["reporter"], "incident.created", incident, {"title": title, "source": "local demo"})
            if status != "open":
                audit(users["admin"], "incident.assigned", incident, {"assignee": {"from": None, "to": users["responder"].pk}})
                path = ["open", "triaged", "in_progress", "resolved", "closed"]
                for before, after in zip(path, path[1:path.index(status)+1]):
                    audit(users["responder"], "incident.transitioned", incident, {"status": {"from": before, "to": after}, "note": "Seeded example transition for local demonstration."})
            if i < 5:
                comment = Comment.objects.create(incident=incident, author=users["responder"], body="Investigation is underway. I'm reviewing service metrics and the most recent deployment.")
                audit(users["responder"], "comment.created", incident, {"comment_id": comment.pk})
        self.stdout.write(self.style.SUCCESS("Demo ready: admin@caseflow.local, responder@caseflow.local, reporter@caseflow.local. Password is CASEFLOW_DEMO_PASSWORD."))
