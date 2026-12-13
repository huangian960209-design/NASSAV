"""Browser session entry points; business API permissions live in ``access``."""

import json

from django.contrib.auth import (
    authenticate,
    get_user_model,
    login,
    logout,
    update_session_auth_hash,
)
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .access import has_operator, is_operator, list_operator_users
from .models import OperatorProfile

AVATAR_PRESETS = (
    "coral",
    "blue",
    "amber",
    "emerald",
    "violet",
    "rose",
    "teal",
    "indigo",
)


def _response(status: int, message: str, data=None) -> JsonResponse:
    response = JsonResponse(
        {"code": status, "message": message, "data": data}, status=status
    )
    response["Cache-Control"] = "no-store"
    return response


def _default_avatar_color(user_id: int) -> str:
    return AVATAR_PRESETS[(max(user_id, 1) - 1) % len(AVATAR_PRESETS)]


def _serialize_profiles() -> list[dict]:
    users = list_operator_users()
    if not users:
        return []
    user_ids = [user.pk for user in users]
    stored = {
        profile.user_id: profile.avatar_color
        for profile in OperatorProfile.objects.filter(user_id__in=user_ids)
    }
    return [
        {
            "id": user.pk,
            "username": user.get_username(),
            "avatar_color": stored.get(user.pk) or _default_avatar_color(user.pk),
        }
        for user in users
    ]


def _parse_json_dict(request) -> tuple[dict | None, JsonResponse | None]:
    try:
        payload = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None, _response(400, "请求格式错误")
    if not isinstance(payload, dict):
        return None, _response(400, "请求格式错误")
    return payload, None


def _validate_username(raw_username) -> tuple[str | None, str | None]:
    if not isinstance(raw_username, str):
        return None, "请输入有效的用户名"
    username = raw_username.strip()
    if not username or len(username) > 150:
        return None, "请输入有效的用户名"
    user_model = get_user_model()
    try:
        user_model._meta.get_field("username").run_validators(username)
    except ValidationError:
        return (
            None,
            "用户名格式不正确（仅支持字母、数字及 @/./+/-/_，且不可包含空白）",
        )
    return username, None


def _validate_password(raw_password) -> str | None:
    if not isinstance(raw_password, str):
        return "密码至少需要 8 个字符"
    if len(raw_password) < SETUP_PASSWORD_MIN_LENGTH or not raw_password.strip():
        return "密码至少需要 8 个字符"
    return None


def _validate_avatar_color(
    raw_color, *, fallback: str = "coral"
) -> tuple[str | None, str | None]:
    if raw_color is None:
        return fallback, None
    if not isinstance(raw_color, str) or raw_color not in AVATAR_PRESETS:
        return None, "不支持的头像颜色"
    return raw_color, None


@require_GET
@ensure_csrf_cookie
def session_view(request):
    """Issue a CSRF cookie and report whether this browser has an operator session."""
    active = is_operator(request.user)
    setup_required = False if active else not has_operator()
    return _response(
        200,
        "success",
        {
            "authenticated": active,
            "username": request.user.get_username() if active else None,
            "setup_required": setup_required,
            "profiles": _serialize_profiles(),
        },
    )


LOGIN_RATE_LIMIT_MAX = 10
LOGIN_RATE_LIMIT_WINDOW = 300
SETUP_PASSWORD_MIN_LENGTH = 8


@require_POST
@csrf_protect
def login_view(request):
    client_ip = request.META.get("REMOTE_ADDR", "unknown")
    rate_key = f"auth:login_fail:{client_ip}"
    if cache.get(rate_key, 0) >= LOGIN_RATE_LIMIT_MAX:
        return _response(429, "登录尝试过于频繁，请稍后再试")

    payload, error = _parse_json_dict(request)
    if error:
        return error
    username = payload.get("username")
    password = payload.get("password")
    if not isinstance(username, str) or not isinstance(password, str):
        return _response(400, "请输入用户名和密码")
    user = authenticate(request, username=username, password=password)
    if user is None or not is_operator(user):
        failures = cache.get(rate_key, 0) + 1
        cache.set(rate_key, failures, timeout=LOGIN_RATE_LIMIT_WINDOW)
        return _response(401, "用户名或密码错误")
    cache.delete(rate_key)
    login(request, user)
    return _response(
        200,
        "success",
        {
            "authenticated": True,
            "username": user.get_username(),
            "setup_required": False,
            "profiles": _serialize_profiles(),
        },
    )


@require_POST
@csrf_protect
def setup_view(request):
    """Create the initial operator superuser account when none exists yet."""
    payload, error = _parse_json_dict(request)
    if error:
        return error

    username, username_error = _validate_username(payload.get("username"))
    if username_error:
        return _response(400, username_error)

    password = payload.get("password")
    password_error = _validate_password(password)
    if password_error:
        return _response(400, password_error)

    avatar_color, color_error = _validate_avatar_color(
        payload.get("avatar_color"), fallback="coral"
    )
    if color_error:
        return _response(400, color_error)

    user_model = get_user_model()
    with transaction.atomic():
        if has_operator():
            return _response(409, "管理员账号已存在，请直接登录")
        if user_model.objects.filter(username=username).exists():
            return _response(409, "该用户名已被使用")
        user = user_model.objects.create_superuser(
            username=username, email="", password=password
        )
        OperatorProfile.objects.create(user=user, avatar_color=avatar_color)

    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    return _response(
        200,
        "success",
        {
            "authenticated": True,
            "username": user.get_username(),
            "setup_required": False,
            "profiles": _serialize_profiles(),
        },
    )


@require_POST
@csrf_protect
def logout_view(request):
    if not is_operator(request.user):
        return _response(401, "请先登录")
    logout(request)
    return _response(
        200,
        "success",
        {
            "authenticated": False,
            "setup_required": not has_operator(),
            "profiles": _serialize_profiles(),
        },
    )


@require_http_methods(["GET", "POST"])
@csrf_protect
def profiles_view(request):
    """List or create operator profiles for the authenticated operator."""
    if not request.user.is_authenticated:
        return _response(401, "请先登录")
    if not is_operator(request.user):
        return _response(403, "无权限执行此操作")

    if request.method == "GET":
        return _response(
            200,
            "success",
            {
                "profiles": _serialize_profiles(),
                "current_username": request.user.get_username(),
            },
        )

    payload, error = _parse_json_dict(request)
    if error:
        return error

    username, username_error = _validate_username(payload.get("username"))
    if username_error:
        return _response(400, username_error)

    password = payload.get("password")
    password_error = _validate_password(password)
    if password_error:
        return _response(400, password_error)

    existing_profiles = _serialize_profiles()
    used_colors = {item["avatar_color"] for item in existing_profiles}
    fallback_color = next(
        (color for color in AVATAR_PRESETS if color not in used_colors),
        AVATAR_PRESETS[len(existing_profiles) % len(AVATAR_PRESETS)],
    )
    avatar_color, color_error = _validate_avatar_color(
        payload.get("avatar_color"), fallback=fallback_color
    )
    if color_error:
        return _response(400, color_error)

    user_model = get_user_model()
    with transaction.atomic():
        if user_model.objects.filter(username=username).exists():
            return _response(409, "该用户名已被使用")
        user = user_model.objects.create_superuser(
            username=username, email="", password=password
        )
        OperatorProfile.objects.create(user=user, avatar_color=avatar_color)

    return _response(
        201,
        "success",
        {
            "profile": {
                "id": user.pk,
                "username": user.get_username(),
                "avatar_color": avatar_color,
            },
            "profiles": _serialize_profiles(),
        },
    )


@require_http_methods(["PATCH", "DELETE"])
@csrf_protect
def profile_detail_view(request, user_id: int):
    """Update or delete an operator profile for the authenticated operator."""
    if not request.user.is_authenticated:
        return _response(401, "请先登录")
    if not is_operator(request.user):
        return _response(403, "无权限执行此操作")

    operators = {user.pk: user for user in list_operator_users()}
    target = operators.get(user_id)
    if target is None:
        return _response(404, "找不到该使用者")

    if request.method == "DELETE":
        if target.pk == request.user.pk:
            return _response(400, "无法删除当前登录中的账号，请先切换其他使用者")
        with transaction.atomic():
            if len(list_operator_users()) <= 1:
                return _response(400, "至少需要保留一位管理员账号")
            target.delete()
        return _response(
            200,
            "success",
            {"profiles": _serialize_profiles()},
        )

    payload, error = _parse_json_dict(request)
    if error:
        return error

    new_username = target.get_username()
    if "username" in payload and payload["username"] is not None:
        validated_name, username_error = _validate_username(payload["username"])
        if username_error:
            return _response(400, username_error)
        new_username = validated_name

    new_password = None
    if "password" in payload and payload["password"] not in (None, ""):
        password_error = _validate_password(payload["password"])
        if password_error:
            return _response(400, password_error)
        new_password = payload["password"]

    current_profile = OperatorProfile.objects.filter(user=target).first()
    current_color = (
        current_profile.avatar_color
        if current_profile
        else _default_avatar_color(target.pk)
    )
    avatar_color, color_error = _validate_avatar_color(
        payload.get("avatar_color"), fallback=current_color
    )
    if color_error:
        return _response(400, color_error)

    user_model = get_user_model()
    with transaction.atomic():
        if (
            new_username != target.get_username()
            and user_model.objects.filter(username=new_username)
            .exclude(pk=target.pk)
            .exists()
        ):
            return _response(409, "该用户名已被使用")
        target.username = new_username
        if not target.is_superuser:
            target.is_superuser = True
        if new_password is not None:
            target.set_password(new_password)
        target.save()
        OperatorProfile.objects.update_or_create(
            user=target, defaults={"avatar_color": avatar_color}
        )

    if target.pk == request.user.pk and new_password is not None:
        update_session_auth_hash(request, target)

    current_username = (
        target.get_username()
        if target.pk == request.user.pk
        else request.user.get_username()
    )

    return _response(
        200,
        "success",
        {
            "profile": {
                "id": target.pk,
                "username": target.get_username(),
                "avatar_color": avatar_color,
            },
            "profiles": _serialize_profiles(),
            "current_username": current_username,
        },
    )
