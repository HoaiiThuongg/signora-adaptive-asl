from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.models.app_settings import AppSettings


PARTICIPANT_STATS_PREFIX = "study-statistics:"


async def read_flags(db, prefix: str) -> dict[str, bool]:
    settings = await db.scalars(select(AppSettings).where(AppSettings.setting_key.startswith(prefix)))
    return {setting.setting_key.removeprefix(prefix): setting.setting_value["enabled"] for setting in settings}


async def save_flag(db, key: str, enabled: bool):
    statement = update(AppSettings).where(AppSettings.setting_key == key).values(setting_value={"enabled": enabled})
    updated = await db.execute(statement)
    if updated.rowcount != 1:
        db.add(AppSettings(setting_key=key, setting_value={"enabled": enabled}))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        await db.execute(statement)
        await db.commit()


async def excluded_participants(db) -> set[str]:
    return {code for code, enabled in (await read_flags(db, PARTICIPANT_STATS_PREFIX)).items() if not enabled}
