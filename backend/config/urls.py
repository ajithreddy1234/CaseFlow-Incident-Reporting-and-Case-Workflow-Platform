from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView
from rest_framework.routers import DefaultRouter

from cases.auth import CsrfView, LoginView, LogoutView, MeView, RefreshView, RegisterView
from cases.views import AssigneesView, AuditViewSet, DashboardView, IncidentViewSet, UserViewSet, health

router = DefaultRouter()
router.register("incidents", IncidentViewSet, basename="incident")
router.register("audit", AuditViewSet, basename="audit")
router.register("users", UserViewSet, basename="user")
urlpatterns = [
    path("api/health/", health),
    path("api/auth/csrf/", CsrfView.as_view()), path("api/auth/login/", LoginView.as_view()),
    path("api/auth/register/", RegisterView.as_view()), path("api/auth/refresh/", RefreshView.as_view()),
    path("api/auth/logout/", LogoutView.as_view()), path("api/auth/me/", MeView.as_view()),
    path("api/dashboard/", DashboardView.as_view()), path("api/assignees/", AssigneesView.as_view()),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/", include(router.urls)),
]
