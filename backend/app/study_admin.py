"""Provision study codes and export logs from the configured database."""

import argparse
import asyncio
import csv
import io
import json
import re
from collections import Counter
from secrets import token_urlsafe

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.api.v1.endpoints.study import access_digest
from app.core.database import AsyncSessionLocal, engine
from app.models.lesson_item import LessonItem
from app.models.study import StudyAttempt, StudyParticipant, StudyRun
from app.study_signs import study_label, study_sign_enabled, study_sign_preferences


class ProvisionError(ValueError):
    pass

ASSIGNMENTS = {
    1: (("fixed", "A"), ("adaptive", "B")),
    2: (("adaptive", "A"), ("fixed", "B")),
    3: (("fixed", "B"), ("adaptive", "A")),
    4: (("adaptive", "B"), ("fixed", "A")),
}


async def provision(args):
    async with AsyncSessionLocal() as db:
        try:
            code, token = await create_participant(db, args.participant, args.assignment, args.set_a, args.set_b)
        except ProvisionError as exc:
            raise SystemExit(str(exc)) from exc
    print(f"{code}: {token}")


async def create_participant(db, participant, assignment, set_a, set_b):
    code = participant.strip().upper()
    if not re.fullmatch(r"P[0-9]{2,8}", code):
        raise ProvisionError("Mã người tham gia phải có dạng P01.")
    sets = {"A": set_a, "B": set_b}
    ids = set_a + set_b
    if not set_a or len(set_a) != len(set_b) or len(set(ids)) != len(ids):
        raise ProvisionError("Hai bộ phải có cùng số ký hiệu và không được trùng ID.")
    if await db.get(StudyParticipant, code) is not None:
        raise ProvisionError("Mã người tham gia đã được cấp.")
    items = list(await db.scalars(select(LessonItem).where(LessonItem.id.in_(ids))))
    if len(items) != len(ids) or any(not item.is_active or item.item_type not in ("static", "dynamic") for item in items):
        raise ProvisionError("Chỉ chọn ký hiệu tĩnh hoặc động đang hoạt động.")
    labels = [study_label(item) for item in items]
    if None in labels:
        raise ProvisionError("Bộ thử nghiệm chỉ dùng các ký hiệu động có trong danh sách bài học.")
    preferences = await study_sign_preferences(db)
    disabled = sorted({label for label in labels if not study_sign_enabled(label, preferences)})
    if disabled:
        raise ProvisionError(f"Ký hiệu đang tắt trong thư viện thử nghiệm: {', '.join(disabled)}.")
    kinds = {item.id: item.item_type for item in items}
    if Counter(kinds[item_id] for item_id in set_a) != Counter(kinds[item_id] for item_id in set_b):
        raise ProvisionError("Hai bộ phải có cùng số lượng ký hiệu theo từng loại tĩnh và động.")
    if len(set(labels)) != len(items):
        raise ProvisionError("Hai bộ không được lặp ký hiệu, kể cả từ các bài khác nhau.")
    token = token_urlsafe(18)
    db.add(StudyParticipant(code=code, access_digest=access_digest(token)))
    try:
        await db.flush()
        db.add_all([
            StudyRun(participant_code=code, run_order=index, condition=condition,
                     sign_set=sign_set, item_ids=sets[sign_set])
            for index, (condition, sign_set) in enumerate(ASSIGNMENTS[assignment], start=1)
        ])
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ProvisionError("Không tạo được ca. Kiểm tra mã người tham gia đã được dùng chưa.") from exc
    return code, token


async def detailed_csv(db, *, excluded_codes=()):
    query = (
        select(StudyRun, StudyAttempt, LessonItem)
        .outerjoin(StudyAttempt, StudyRun.id == StudyAttempt.run_id)
        .outerjoin(LessonItem, StudyAttempt.item_id == LessonItem.id)
        .order_by(StudyRun.participant_code, StudyRun.run_order, StudyAttempt.sequence)
    )
    if excluded_codes:
        query = query.where(StudyRun.participant_code.not_in(excluded_codes))
    fields = [
        "participant", "run_id", "run_order", "condition", "sign_set", "assigned_item_ids",
        "started_at_utc", "ended_at_utc", "completion", "helpfulness",
        "sequence", "item_id", "sign", "item_type", "valid_number", "recorded_at_utc",
        "status", "is_correct", "predicted_sign", "model_confidence", "duration_ms",
        "feedback_level_shown", "feedback_error_type", "feedback_version", "error_types", "skip_exception",
    ]
    rows = await db.execute(query)
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=fields)
    writer.writeheader()
    for run, attempt, item in rows:
        row = {
            "participant": run.participant_code, "run_id": run.id, "run_order": run.run_order,
            "condition": run.condition, "sign_set": run.sign_set,
            "assigned_item_ids": json.dumps(run.item_ids),
            "started_at_utc": run.started_at, "ended_at_utc": run.ended_at,
            "completion": "completed" if run.ended_at else "in_progress" if run.started_at else "pending",
            "helpfulness": run.helpfulness,
        }
        if attempt:
            observation = attempt.result["observation"]
            row.update({key: observation[key] for key in fields if key in observation})
            row.update(sequence=attempt.sequence, item_id=attempt.item_id, sign=item.sign_label,
                       item_type=item.item_type, valid_number=attempt.valid_number,
                       recorded_at_utc=attempt.created_at,
                       error_types="|".join(error["type"] for error in observation["errors"]))
        # Spreadsheet apps can interpret strings beginning with these characters as formulas.
        writer.writerow({
            key: "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@"))
            else value for key, value in row.items()
        })

    return output.getvalue()


async def export(args):
    async with AsyncSessionLocal() as db:
        content = await detailed_csv(db)
    with open(args.output, "x", newline="", encoding="utf-8-sig") as output:
        output.write(content)


async def run(callback, args):
    try:
        await callback(args)
    finally:
        await engine.dispose()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    provision_parser = commands.add_parser("provision")
    provision_parser.add_argument("participant")
    provision_parser.add_argument("--assignment", type=int, choices=ASSIGNMENTS, required=True)
    provision_parser.add_argument("--set-a", type=int, nargs="+", required=True)
    provision_parser.add_argument("--set-b", type=int, nargs="+", required=True)
    export_parser = commands.add_parser("export")
    export_parser.add_argument("output")
    args = parser.parse_args()
    asyncio.run(run(provision if args.command == "provision" else export, args))


if __name__ == "__main__":
    main()
