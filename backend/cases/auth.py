from django.conf import settings
from django.contrib.auth import authenticate
from django.db import IntegrityError, transaction
from django.middleware.csrf import get_token, rotate_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from drf_spectacular.utils import extend_schema
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from .models import User
from .serializers import LoginSerializer, RegisterSerializer, UserSerializer
from .services import audit


def token_response(user, request, status=200):
    refresh = RefreshToken.for_user(user)
    response = Response({"access": str(refresh.access_token), "user": UserSerializer(user).data}, status=status)
    response.set_cookie(settings.REFRESH_COOKIE, str(refresh), httponly=True, secure=settings.COOKIE_SECURE,
                        samesite="Lax", path="/api/auth/", max_age=86400)
    response["Cache-Control"] = "no-store"
    return response


@method_decorator(csrf_protect, name="dispatch")
class PublicAuthView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def get_authenticate_header(self, request):
        return 'Bearer realm="api"'


class CsrfView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @method_decorator(ensure_csrf_cookie)
    @extend_schema(responses={200: dict})
    def get(self, request):
        response = Response({"csrfToken": get_token(request)})
        response["Cache-Control"] = "no-store"
        return response


class LoginView(PublicAuthView):
    @extend_schema(request=LoginSerializer, responses={200: dict})
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(request, email=serializer.validated_data["email"].strip().lower(), password=serializer.validated_data["password"])
        if user is None:
            raise AuthenticationFailed("Email or password is incorrect.")
        rotate_token(request)
        audit(user, "auth.login")
        return token_response(user, request)


class RegisterView(PublicAuthView):
    @extend_schema(request=RegisterSerializer, responses={201: dict})
    def post(self, request):
        if not settings.ALLOW_REGISTRATION:
            raise PermissionDenied("Registration is disabled. Contact your administrator.")
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                user = serializer.save()
                audit(user, "auth.registered")
        except IntegrityError as exc:
            raise ValidationError({"email": "An account already exists with this email."}) from exc
        rotate_token(request)
        return token_response(user, request, 201)


class RefreshView(PublicAuthView):
    @extend_schema(request=None, responses={200: dict})
    def post(self, request):
        raw = request.COOKIES.get(settings.REFRESH_COOKIE, "")
        try:
            token = RefreshToken(raw)
            with transaction.atomic():
                OutstandingToken.objects.select_for_update().get(jti=token["jti"])
                token = RefreshToken(raw)  # Recheck blacklist after the lock.
                user = User.objects.get(pk=token["user_id"], is_active=True)
                if token.get("hash_password") != get_md5_hash_password(user.password):
                    raise TokenError("Password changed")
                token.blacklist()
                return token_response(user, request)
        except (TokenError, User.DoesNotExist, OutstandingToken.DoesNotExist, KeyError) as exc:
            raise AuthenticationFailed("Your session expired. Please sign in again.") from exc


class LogoutView(PublicAuthView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        try:
            RefreshToken(request.COOKIES.get(settings.REFRESH_COOKIE, "")).blacklist()
        except TokenError:
            pass
        response = Response(status=204)
        response.delete_cookie(settings.REFRESH_COOKIE, path="/api/auth/", samesite="Lax")
        return response


class MeView(APIView):
    @extend_schema(responses=UserSerializer)
    def get(self, request):
        return Response(UserSerializer(request.user).data)
