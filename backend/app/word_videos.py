"""Video mẫu cho bài Ký hiệu động và game. Dán URL video vào các ô trống."""

import argparse
import asyncio

from sqlalchemy import select

from app.core.database import AsyncSessionLocal, engine
from app.models.lesson_item import LessonItem

WORD_VIDEOS = {
    "HELLO": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741731/hello.mp4",
    "THANKYOU": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741731/thankYou.mp4",
    "HAPPY": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741731/happy.mp4",
    "SAD": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741730/sad.mp4",
    "PLEASE": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741732/please.mp4",
    "WATER": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741733/water.mp4",
    "AIRPLANE": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741730/airPlane.mp4",
    "HUNGRY": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741731/hungry.mp4",
    "FINISH": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741730/finish.mp4",
    "BYE": "https://res.cloudinary.com/zm4ykptz/video/upload/v1796741730/bye.mp4",
}


def word_video(label: str) -> str:
    return WORD_VIDEOS.get("".join(char for char in label.upper() if char.isalnum()), "").strip()


async def sync_word_videos(*, fill_missing=False):
    try:
        async with AsyncSessionLocal() as db:
            items = await db.scalars(select(LessonItem).where(LessonItem.item_type == "dynamic"))
            updated = 0
            for item in items:
                url = word_video(item.sign_label)
                previous = (item.media or {}).get("demo_video")
                if url and previous != url and (not fill_missing or not previous):
                    item.media = {**(item.media or {}), "demo_video": url}
                    updated += 1
            await db.commit()
            print(f"Updated {updated} word video links.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fill-missing", action="store_true", help="Giữ các video đã có trong database.")
    args = parser.parse_args()
    asyncio.run(sync_word_videos(fill_missing=args.fill_missing))
