"""Single-operator session access for the Nyxia API and task stream."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Q
from rest_framework.authentication import SessionAuthentication
from rest_framework.permissions import BasePermission


def list_operator_users() -> list:
    """Return all active operator accounts ordered by creation id."""
    user_model = get_user_model()
    return list(
        user_model.objects.filter(
            Q(is_superuser=True) | Q(username=settings.NASSAV_OPERATOR_USERNAME),
            is_active=True,
        ).order_by("id")
    )


def has_operator() -> bool:
    """Return True if at least one active operator account exists."""
    return bool(list_operator_users())


def is_operator(user) -> bool:
    """Active superusers and the legacy configured operator account may access business data."""
    if not (user and user.is_authenticated and user.is_active):
        return False
    return bool(
        getattr(user, "is_superuser", False)
        or user.get_username() == settings.NASSAV_OPERATOR_USERNAME
    )


class OperatorSessionAuthentication(SessionAuthentication):
    """Return 401 for missing sessions while preserving Django's CSRF checks."""

    def authenticate_header(self, request):
        return 'Session realm="Nyxia"'


class IsOperator(BasePermission):
    def has_permission(self, request, view):
        return is_operator(request.user)
