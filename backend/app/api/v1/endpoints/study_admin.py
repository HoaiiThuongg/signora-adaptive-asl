import csv
import io
import logging
from collections import Counter, defaultdict
from secrets import token_urlsafe
from statistics import mean, median
from typing import Literal, get_args

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.study import SurveyItem, access_digest
from app.core.config import settings
from app.core.database import get_db
from app.core.study_admin_auth import (
    COOKIE, SESSION_SECONDS, accepts_password, new_session, require_admin,
    require_admin_header, reserve_login, sessions,
)
from app.models.lesson_item import LessonItem
from app.models.lesson import Lesson
from app.models.study import StudyAttempt, StudyParticipant, StudyRun
from app.models.version import Version
from app.schemas.lesson import LessonCreateRequest, LessonItemCreateRequest, MediaSchema, StepSchema
from app.services.lesson_service import LessonService
from app.study_admin import ASSIGNMENTS, ProvisionError, create_participant, detailed_csv
from app.study_preferences import PARTICIPANT_STATS_PREFIX, excluded_participants, save_flag
from app.study_signs import set_study_sign_enabled, study_dynamic_label, study_label, study_sign_enabled, study_sign_preferences

router = APIRouter(prefix="/study-admin", tags=["study-admin"])
audit = logging.getLogger("uvicorn.error")
COOKIE_PATH = f"{settings.API_V1_PREFIX}/study-admin"


class Login(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=256)


class Provision(BaseModel):
    participant: str = Field(min_length=1, max_length=32)
    assignment: Literal[1, 2, 3, 4]
    set_a: list[int] = Field(min_length=1, max_length=26)
    set_b: list[int] = Field(min_length=1, max_length=26)


class NewStudyLesson(BaseModel):
    title: str = Field(min_length=1, max_length=200, pattern=r"\S")
    label: str = Field(min_length=1, max_length=80, pattern=r"\S")
    item_type: Literal["static", "dynamic"]
    difficulty: Literal[1, 2, 3]
    video: HttpUrl | None = None
    instructions: str = Field(default="", max_length=2000)


@router.post("/lessons", status_code=201, dependencies=[Depends(require_admin_header)])
async def create_study_lesson(payload: NewStudyLesson, admin: str = Depends(require_admin),
                              db: AsyncSession = Depends(get_db)):
    label = payload.label.strip().upper()
    if payload.item_type == "dynamic":
        label = study_dynamic_label(label)
        if label is None:
            raise HTTPException(422, "Chọn một ký hiệu trong danh sách bài học động.")
    version_code = "v1" if payload.item_type == "static" or label in {"J", "Z"} else "v2"
    version = await db.scalar(select(Version).where(Version.code == version_code, Version.is_active == True))
    if not version:
        raise HTTPException(409, "Chưa có chương trình học tương ứng trong thư viện.")
    if payload.item_type == "static" and (len(label) != 1 or label not in "ABCDEFGHIKLMNOPQRSTUVWXY"):
        raise HTTPException(422, "Chọn một chữ cái ASL tĩnh trong danh mục.")
    existing = await db.scalar(select(func.count()).select_from(LessonItem).where(
        func.upper(LessonItem.sign_label) == label, LessonItem.is_active == True,
    ))
    if existing:
        raise HTTPException(409, "Ký hiệu này đã có trong thư viện. Chọn bài hiện có để tạo bộ.")
    order = await db.scalar(select(func.max(Lesson.order_index)).where(Lesson.version_id == version.id))
    lines = [line.strip() for line in payload.instructions.splitlines() if line.strip()]
    lesson = await LessonService(db).create_lesson(version.id, LessonCreateRequest(
        title=payload.title.strip(), order_index=(order or 0) + 1,
        items=[LessonItemCreateRequest(
            sign_label=label, item_type=payload.item_type, order_index=1,
            difficulty=str(payload.difficulty), media=MediaSchema(demo_video=str(payload.video)) if payload.video else None,
            steps=[StepSchema(step_number=i, instruction=text) for i, text in enumerate(lines, 1)],
        )],
    ))
    audit.info("Study admin %s created lesson %s", admin, lesson.id)
    return {"id": lesson.id}


@router.post("/login", dependencies=[Depends(require_admin_header)])
async def login(payload: Login, request: Request, response: Response):
    if not settings.STUDY_ADMIN_ACCOUNTS:
        raise HTTPException(503, "Chưa cấu hình tài khoản điều phối trên backend.")
    reserve_login(request)
    username = payload.username.strip()
    if not await run_in_threadpool(accepts_password, username, payload.password):
        raise HTTPException(401, "Tên đăng nhập hoặc mật khẩu chưa đúng.")

    sessions.pop(request.cookies.get(COOKIE, ""), None)
    response.set_cookie(
        COOKIE, new_session(username), max_age=SESSION_SECONDS,
        secure=settings.STUDY_ADMIN_SECURE_COOKIE, httponly=True, samesite="strict",
        path=COOKIE_PATH,
    )
    response.headers["Cache-Control"] = "no-store"
    return {"username": username}


@router.post("/logout", dependencies=[Depends(require_admin_header)])
async def logout(request: Request, response: Response):
    sessions.pop(request.cookies.get(COOKIE, ""), None)
    response.delete_cookie(COOKIE, path=COOKIE_PATH)
    return {"ok": True}


@router.get("/session")
async def session(response: Response, username: str = Depends(require_admin)):
    response.headers["Cache-Control"] = "no-store"
    return {"username": username}


@router.get("/catalog")
async def catalog(response: Response, _admin: str = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    items = await db.scalars(
        select(LessonItem).where(LessonItem.is_active == True, LessonItem.item_type.in_(("static", "dynamic")))
        .order_by(LessonItem.sign_label, LessonItem.id)
    )
    preferences = await study_sign_preferences(db)
    response.headers["Cache-Control"] = "no-store"
    result = []
    for item in items:
        label = study_label(item)
        if label is not None:
            result.append({
                "id": item.id, "label": item.sign_label, "canonical_label": label,
                "difficulty": item.difficulty, "item_type": item.item_type,
                "video": (item.media or {}).get("demo_video"),
                "study_enabled": study_sign_enabled(label, preferences),
            })
    return result


class StudyAvailability(BaseModel):
    enabled: bool


@router.post("/catalog/{item_id}/availability", dependencies=[Depends(require_admin_header)])
async def update_availability(item_id: int, payload: StudyAvailability, admin: str = Depends(require_admin),
                              db: AsyncSession = Depends(get_db)):
    item = await db.get(LessonItem, item_id)
    label = study_label(item) if item is not None and item.is_active else None
    if label is None:
        raise HTTPException(404, "Ký hiệu không có trong thư viện thử nghiệm.")
    await set_study_sign_enabled(db, label, payload.enabled)
    audit.info("Study admin %s set study sign %s enabled=%s", admin, label, payload.enabled)
    return {"canonical_label": label, "study_enabled": payload.enabled}


async def run_summaries(db):
    runs = list(await db.scalars(select(StudyRun).order_by(StudyRun.participant_code, StudyRun.run_order)))
    attempts = await db.scalars(select(StudyAttempt).order_by(StudyAttempt.run_id, StudyAttempt.sequence))
    attempts_by_run = defaultdict(list)
    for attempt in attempts:
        attempts_by_run[attempt.run_id].append(attempt)

    item_types = dict((await db.execute(select(LessonItem.id, LessonItem.item_type))).all())
    summaries = []
    for run in runs:
        samples = attempts_by_run[run.id]
        by_type = {}
        for kind in ("static", "dynamic"):
            ids = [item_id for item_id in run.item_ids if item_types.get(item_id) == kind]
            if ids:
                by_type[kind] = summarize_samples(ids, [a for a in samples if a.item_id in ids])
        summaries.append({
            "participant": run.participant_code, "run_id": run.id, "run_order": run.run_order,
            "condition": run.condition, "sign_set": run.sign_set,
            "status": "done" if run.helpfulness is not None else "survey" if run.ended_at else
                      "active" if run.started_at else "pending",
            "items_finished": run.item_index, "helpfulness": run.helpfulness,
            "ratings_by_type": run.ratings_by_type or {},
            "practice_done": run.ended_at is not None,
            "duration_seconds": (run.ended_at - run.started_at).total_seconds() if run.ended_at and run.started_at else None,
            "by_type": by_type,
            **summarize_samples(run.item_ids, samples),
        })
    return summaries


def summarize_samples(item_ids, samples):
    first_correct = {}
    valid = 0
    skipped = 0
    excluded = 0
    incidents = Counter()
    for attempt in samples:
        observation = attempt.result["observation"]
        status = observation.get("status")
        if status == "skipped":
            reason = observation.get("skip_exception")
            if reason in ("outside_lesson_catalog", "excluded_study_letter", "disabled_study_sign"):
                excluded += 1
            else:
                skipped += 1
            if reason:
                incidents[reason] += 1
        elif status and status != "recognized":
            incidents[status] += 1
        if attempt.valid_number is not None:
            valid += 1
            if observation.get("is_correct") is True:
                first_correct.setdefault(attempt.item_id, attempt.valid_number)
    first_wrong = {
        attempt.item_id for attempt in samples
        if attempt.valid_number == 1 and attempt.result["observation"].get("is_correct") is False
    }
    durations = [a.result["observation"].get("duration_ms") for a in samples]
    timed = [duration for duration in durations if duration is not None]
    return {
        "item_ids": item_ids, "valid_attempts": valid, "ungraded_attempts": len(samples) - valid - skipped - excluded,
        "skipped": skipped, "incidents": dict(incidents),
        "first_correct": list(first_correct.values()),
        "capture_seconds": sum(timed) / 1000 if timed else None,
        "initial_errors": len(first_wrong),
        "corrected": sum(item_id in first_correct for item_id in first_wrong),
        "correction_attempts": [first_correct[item_id] - 1 for item_id in first_wrong if item_id in first_correct],
    }


def compare_conditions(paired, scope):
    analysis = {}
    for condition in ("fixed", "adaptive"):
        runs = [run for pair in paired for run in pair if run["condition"] == condition]
        rows = runs if scope == "all" else [run["by_type"][scope] for run in runs if scope in run["by_type"]]
        successful = [count for run in rows for count in run["first_correct"]]
        total = sum(run["valid_attempts"] + run["ungraded_attempts"] for run in rows)
        ratings = [run["helpfulness"] for run in runs if run["helpfulness"]] if scope == "all" else []
        correction_attempts = [count for run in rows for count in run["correction_attempts"]]
        time_field = "duration_seconds" if scope == "all" else "capture_seconds"
        durations = [row[time_field] for row in rows if row[time_field] is not None]
        analysis[condition] = {
            "initial_errors": sum(run["initial_errors"] for run in rows),
            "corrected": sum(run["corrected"] for run in rows),
            "median_correction_attempts": median(correction_attempts) if correction_attempts else None,
            "median_duration_seconds": median(durations) if durations else None,
            "survey_count": len(ratings),
            "signs_correct": len(successful), "signs_assigned": sum(len(r["item_ids"]) for r in rows),
            "median_attempts": median(successful) if successful else None,
            "ungraded_rate": sum(r["ungraded_attempts"] for r in rows) / total if total else None,
            "helpfulness": mean(ratings) if ratings else None,
        }
    return analysis


def feedback_ratings(summaries):
    groups = defaultdict(list)
    for run in summaries:
        for kind, ratings in run["ratings_by_type"].items():
            for metric, value in ratings.items():
                groups[run["condition"], kind, metric].append(value)
    return {
        condition: {
            kind: {
                metric: {"mean": mean(values) if values else None, "count": len(values)}
                for metric in ("ease", "helpfulness")
                for values in [groups[condition, kind, metric]]
            }
            for kind in ("static", "dynamic")
        }
        for condition in ("fixed", "adaptive")
    }


@router.get("/overview")
async def overview(response: Response, _admin: str = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    excluded = await excluded_participants(db)
    all_summaries = await run_summaries(db)
    summaries = [run for run in all_summaries if run["participant"] not in excluded]
    incidents = Counter()
    for run in summaries:
        incidents.update(run["incidents"])
    grouped = defaultdict(list)
    for run in all_summaries:
        grouped[run["participant"]].append(run)

    paired = [runs for code, runs in grouped.items()
              if code not in excluded and len(runs) == 2 and all(r["practice_done"] for r in runs)]
    overall = compare_conditions(paired, "all")
    by_type = {}
    for kind in ("static", "dynamic"):
        matching = [pair for pair in paired if all(kind in run["by_type"] for run in pair)]
        by_type[kind] = {"paired_count": len(matching), "analysis": compare_conditions(matching, kind)}
    mixed = [pair for pair in paired if all(set(run["by_type"]) == {"static", "dynamic"} for run in pair)]
    counts = dict.fromkeys(ASSIGNMENTS, 0)
    for runs in grouped.values():
        pattern = tuple((r["condition"], r["sign_set"]) for r in runs)
        for assignment, expected in ASSIGNMENTS.items():
            if pattern == expected:
                counts[assignment] += 1
    participant_rows = list(await db.scalars(select(StudyParticipant).order_by(StudyParticipant.code)))
    included = [participant for participant in participant_rows if participant.code not in excluded]
    questionnaires = [p.questionnaire for p in included if p.questionnaire]
    questionnaire_by_version = {}
    for version in (1, 2):
        responses = [answer for answer in questionnaires if answer.get("_version", 1) == version]
        items = {}
        for key in get_args(SurveyItem):
            ratings = [answer[key] for answer in responses if key in answer]
            scores = [rating for rating in ratings if rating is not None]
            items[key] = {
                "count": len(scores), "mean": mean(scores) if scores else None,
                "distribution": [scores.count(value) for value in range(1, 6)],
                "not_applicable": len(ratings) - len(scores),
            }
        questionnaire_by_version[str(version)] = {"responses": len(responses), "items": items}
    used = {participant.code for participant in participant_rows}
    next_id = next(f"P{i:02}" for i in range(1, len(used) + 2) if f"P{i:02}" not in used)
    response.headers["Cache-Control"] = "no-store"
    return {
        "participants": [
            {"code": participant.code, "runs": grouped[participant.code], "profile": participant.profile,
             "questionnaire": participant.questionnaire, "statistics_enabled": participant.code not in excluded}
            for participant in participant_rows
        ],
        "statistics_excluded_count": len(participant_rows) - len(included),
        "questionnaire_stats": {
            key: {"count": item["count"], "mean": item["mean"]}
            for key, item in questionnaire_by_version["1"]["items"].items()
        },
        "questionnaire_by_version": questionnaire_by_version,
        "practice_incidents": {"skipped": sum(run["skipped"] for run in summaries), "counts": dict(incidents)},
        "feedback_ratings": feedback_ratings(summaries),
        "practice_comments": [
            {"participant": participant.code, "comment": participant.questionnaire["_comment"]}
            for participant in included
            if participant.questionnaire and participant.questionnaire.get("_comment")
        ],
        "paired_count": len(paired), "analysis": overall, "analysis_by_type": by_type,
        "mixed_analysis": {"paired_count": len(mixed), "analysis": compare_conditions(mixed, "all")},
        "suggested_id": next_id, "suggested_assignment": min(counts, key=counts.get),
    }


@router.post("/participants", dependencies=[Depends(require_admin_header)])
async def provision(payload: Provision, response: Response, admin: str = Depends(require_admin),
                    db: AsyncSession = Depends(get_db)):
    try:
        code, token = await create_participant(db, payload.participant, payload.assignment, payload.set_a, payload.set_b)
    except ProvisionError as exc:
        raise HTTPException(422, str(exc)) from exc
    audit.info("Study admin %s created participant %s", admin, code)
    response.headers["Cache-Control"] = "no-store"
    return {"code": code, "access_code": token}


@router.post("/participants/{code}/statistics", dependencies=[Depends(require_admin_header)])
async def update_statistics(code: str, payload: StudyAvailability, admin: str = Depends(require_admin),
                            db: AsyncSession = Depends(get_db)):
    participant = await db.get(StudyParticipant, code.strip().upper())
    if participant is None:
        raise HTTPException(404, "Không tìm thấy người tham gia.")
    code = participant.code
    await save_flag(db, PARTICIPANT_STATS_PREFIX + code, payload.enabled)
    audit.info("Study admin %s set participant %s statistics enabled=%s", admin, code, payload.enabled)
    return {"code": code, "statistics_enabled": payload.enabled}


@router.post("/participants/{code}/rotate", dependencies=[Depends(require_admin_header)])
async def rotate(code: str, response: Response, admin: str = Depends(require_admin),
                 db: AsyncSession = Depends(get_db)):
    participant = await db.get(StudyParticipant, code)
    if participant is None:
        raise HTTPException(404, "Không tìm thấy người tham gia.")
    token = token_urlsafe(18)
    participant.access_digest = access_digest(token)
    await db.commit()
    audit.info("Study admin %s rotated access for %s", admin, code)
    response.headers["Cache-Control"] = "no-store"
    return {"code": code, "access_code": token}


@router.get("/export/{kind}")
async def export(kind: Literal["summary", "detail", "paired", "questionnaire"], admin: str = Depends(require_admin),
                 db: AsyncSession = Depends(get_db)):
    excluded = await excluded_participants(db)
    if kind == "detail":
        content = await detailed_csv(db, excluded_codes=excluded)
    elif kind == "questionnaire":
        output = io.StringIO(newline="")
        writer = csv.writer(output)
        keys = get_args(SurveyItem)
        writer.writerow(["participant", *keys, "survey_version", "comment"])
        participants = await db.scalars(
            select(StudyParticipant).order_by(StudyParticipant.code)
        )
        for participant in participants:
            if participant.code not in excluded and participant.questionnaire:
                answers = participant.questionnaire
                comment = answers.get("_comment", "")
                if comment.lstrip().startswith(("=", "+", "-", "@")):
                    comment = "'" + comment
                writer.writerow([
                    participant.code,
                    *("N/A" if key in answers and answers[key] is None else answers.get(key) for key in keys),
                    answers.get("_version", 1),
                    comment,
                ])
        content = output.getvalue()
    elif kind == "paired":
        output = io.StringIO(newline="")
        writer = csv.writer(output)
        fields = ["sign_set", "initial_errors", "corrected", "median_correction_attempts", "duration_seconds", "helpfulness"]
        writer.writerow(["participant", *[f"{condition}_{field}" for condition in ("fixed", "adaptive") for field in fields]])
        grouped = defaultdict(dict)
        for run in await run_summaries(db):
            if run["participant"] not in excluded:
                grouped[run["participant"]][run["condition"]] = run
        for code, matches in grouped.items():
            if len(matches) != 2 or not all(run["practice_done"] for run in matches.values()):
                continue
            values = [code]
            for condition in ("fixed", "adaptive"):
                run = matches[condition]
                attempts = run["correction_attempts"]
                values.extend([run["sign_set"], run["initial_errors"], run["corrected"],
                               median(attempts) if attempts else None, run["duration_seconds"],
                               run["helpfulness"] or None])
            writer.writerow(values)
        content = output.getvalue()
    else:
        output = io.StringIO(newline="")
        writer = csv.writer(output)
        writer.writerow(["participant", "condition", "sign_set", "status", "items_assigned", "items_correct",
                         "valid_attempts", "ungraded_attempts", "median_attempts_on_success", "helpfulness",
                         "item_type", "initial_errors", "corrected", "median_correction_attempts", "capture_seconds",
                         "skipped", "incidents", "ease_rating", "feedback_helpfulness_rating"])
        for run in await run_summaries(db):
            if run["participant"] in excluded:
                continue
            for scope, metrics in [("all", run), *run["by_type"].items()]:
                successful = metrics["first_correct"]
                corrections = metrics["correction_attempts"]
                ratings = run["ratings_by_type"].get(scope, {})
                writer.writerow([
                    run["participant"], run["condition"], run["sign_set"], run["status"], len(metrics["item_ids"]),
                    len(successful), metrics["valid_attempts"], metrics["ungraded_attempts"],
                    median(successful) if successful else None, run["helpfulness"] if scope == "all" else None,
                    scope, metrics["initial_errors"], metrics["corrected"],
                    median(corrections) if corrections else None, metrics["capture_seconds"],
                    metrics["skipped"], "; ".join(f"{code}={count}" for code, count in sorted(metrics["incidents"].items())),
                    ratings.get("ease"), ratings.get("helpfulness"),
                ])
        content = output.getvalue()
    audit.info("Study admin %s exported %s CSV", admin, kind)
    return Response("\ufeff" + content, media_type="text/csv", headers={
        "Content-Disposition": f'attachment; filename="signora-study-{kind}.csv"',
        "Cache-Control": "no-store",
    })
