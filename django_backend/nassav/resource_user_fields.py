"""Validation helpers for per-resource user fields (rating, notes, titles, region)."""

MAX_USER_NOTE_LENGTH = 10000
MAX_TRANSLATED_TITLE_LENGTH = 1024
MAX_REGION_LENGTH = 64


def normalize_rating(value) -> int:
    """Return 0–4; raises ValueError if invalid."""
    if value is None:
        return 0
    if isinstance(value, bool):
        raise ValueError("rating must be an integer")
    try:
        rating = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError("rating must be an integer") from exc
    if rating < 0 or rating > 4:
        raise ValueError("rating must be between 0 and 4")
    return rating


def normalize_user_note(value) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("user_note must be a string")
    note = value.replace("\r\n", "\n").strip()
    if len(note) > MAX_USER_NOTE_LENGTH:
        raise ValueError(f"user_note must be at most {MAX_USER_NOTE_LENGTH} characters")
    return note


def normalize_region(value) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("region must be a string")
    region = " ".join(value.replace("\r\n", " ").replace("\n", " ").split())
    if len(region) > MAX_REGION_LENGTH:
        raise ValueError(f"region must be at most {MAX_REGION_LENGTH} characters")
    return region


def normalize_translated_title(value) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("translated_title must be a string")
    title = " ".join(value.replace("\r\n", "\n").split())
    if len(title) > MAX_TRANSLATED_TITLE_LENGTH:
        raise ValueError(
            f"translated_title must be at most {MAX_TRANSLATED_TITLE_LENGTH} characters"
        )
    return title
