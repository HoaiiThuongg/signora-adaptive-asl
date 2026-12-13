import re

from app.study_preferences import read_flags, save_flag


STUDY_DYNAMIC_LESSON_LABELS = frozenset({
    "J", "Z", "HELLO", "THANK YOU", "HAPPY", "SAD", "PLEASE",
    "WATER", "AIRPLANE", "HUNGRY", "FINISH", "BYE",
})
DISABLED_BY_DEFAULT = frozenset({"J", "Z", "P"})
PREFERENCE_PREFIX = "study-sign:"

_LABELS_BY_KEY = {
    **{label.replace(" ", ""): label for label in STUDY_DYNAMIC_LESSON_LABELS},
    "THANKS": "THANK YOU",
    "GOODBYE": "BYE",
    "SEEYOULATER": "BYE",
}


def study_dynamic_label(label: str) -> str | None:
    return _LABELS_BY_KEY.get(re.sub(r"[^A-Z0-9]+", "", label.upper()))


def study_label(item) -> str | None:
    if item.item_type == "dynamic":
        return study_dynamic_label(item.sign_label)
    if item.item_type == "static":
        label = item.sign_label.strip().upper()
        if len(label) == 1 and "A" <= label <= "Z":
            return label
    return None


async def study_sign_preferences(db) -> dict[str, bool]:
    return await read_flags(db, PREFERENCE_PREFIX)


def study_sign_enabled(label: str, preferences: dict[str, bool]) -> bool:
    return preferences.get(label, label not in DISABLED_BY_DEFAULT)


async def set_study_sign_enabled(db, label: str, enabled: bool):
    await save_flag(db, PREFERENCE_PREFIX + label, enabled)
