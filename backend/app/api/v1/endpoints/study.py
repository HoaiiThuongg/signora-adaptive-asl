from datetime import datetime
from hashlib import sha256
from typing import Literal
from typing_extensions import TypedDict
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.lesson_item import LessonItem
from app.models.study import StudyAttempt, StudyParticipant, StudyRun
from app.study_signs import DISABLED_BY_DEFAULT, study_label, study_sign_enabled, study_sign_preferences

router = APIRouter(prefix="/study", tags=["User study"])
MAX_VALID_ATTEMPTS = 6


def access_digest(code: str) -> str:
    return sha256(code.strip().encode()).hexdigest()


class Access(BaseModel):
    code: str = Field(min_length=16, max_length=128)


class RunAccess(Access):
    run_id: int


StudyItemType = Literal["static", "dynamic"]


class SignTypeRating(BaseModel):
    helpfulness: int | None = Field(default=None, ge=1, le=5)
    ease: int | None = Field(default=None, ge=1, le=5)


class Survey(RunAccess):
    helpfulness: int = Field(ge=0, le=5)
    ratings_by_type: dict[StudyItemType, SignTypeRating] = Field(default_factory=dict)


class Enrollment(Access):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    age: int = Field(ge=18, le=120)
    experience: Literal["none", "beginner", "experienced"]
    camera_experience: Literal["rarely", "sometimes", "often"]
    consent: Literal[True]


SurveyItem = Literal[
    "learnability", "efficiency", "effectiveness", "recovery", "satisfaction", "clarity",
    "appearance", "engagement", "adaptive_actionable", "adaptive_timing",
    "adaptive_detail", "adaptive_preference",
]


class FinalSurvey(Access):
    version: Literal[1, 2] = 1
    answers: dict[SurveyItem, int | None] = Field(default_factory=dict)
    comment: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def validate_answers(self):
        for key, value in self.answers.items():
            if value is None:
                if self.version != 2 or key not in (
                    "adaptive_actionable", "adaptive_timing", "adaptive_detail",
                ):
                    raise ValueError("Câu này chỉ nhận điểm từ 1 đến 5.")
            elif not 1 <= value <= 5:
                raise ValueError("Điểm khảo sát phải từ 1 đến 5.")
        return self


class ErrorObservation(BaseModel):
    type: Literal["handshape", "orientation", "location", "movement"]
    severity: Literal["low", "medium", "high"]
    details: str | None = Field(default=None, max_length=500)


class ComponentHistory(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level: Literal[1, 2, 3] | None = None
    wrong_streak: int = Field(default=0, ge=0)
    correct_streak: int = Field(default=0, ge=0)
    total_wrong: int = Field(default=0, ge=0)
    total_correct: int = Field(default=0, ge=0)
    last_result: Literal["wrong", "correct"] | None = None
    needs_review: bool = False
    attempts: int = Field(default=0, ge=0)
    recent: list[Literal["wrong", "correct"]] = Field(default_factory=list, max_length=10)
    last_feedback_level: Literal[1, 2, 3] | None = None
    feedbacks_shown: int = Field(default=0, ge=0)
    corrections: int = Field(default=0, ge=0)
    fixed_after_level: dict[Literal["1", "2", "3"], int] = Field(default_factory=dict)


class PracticeHistory(BaseModel):
    model_config = ConfigDict(extra="forbid")
    failed_attempts: int = Field(default=0, ge=0)


class FeedbackHistory(TypedDict, total=False):
    __pydantic_config__ = ConfigDict(extra="forbid")
    H: ComponentHistory
    L: ComponentHistory
    O: ComponentHistory
    M: ComponentHistory
    _practice: PracticeHistory


class Observation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_id: UUID
    revision: int = Field(ge=0)
    item_id: int
    status: Literal[
        "recognized", "uncertain", "no_hand", "invalid_landmarks",
        "unsupported_target", "ai_request_failed", "camera_error", "skipped",
    ]
    is_correct: bool | None = None
    predicted_sign: str | None = Field(default=None, max_length=100)
    model_confidence: float | None = Field(default=None, ge=0, le=1)
    duration_ms: int | None = Field(default=None, ge=0)
    feedback_level_shown: Literal[1, 2, 3] | None = None
    feedback_error_type: Literal["handshape", "orientation", "location", "movement"] | None = None
    feedback_version: str | None = Field(default=None, max_length=100)
    errors: list[ErrorObservation] = Field(default_factory=list, max_length=4)
    history: FeedbackHistory = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_grade(self):
        if (self.status == "recognized") != (self.is_correct is not None):
            raise ValueError("Cần kết quả đúng/sai cho lần nhận diện hợp lệ.")
        if self.is_correct is not False and (self.feedback_level_shown or self.feedback_error_type or self.errors):
            raise ValueError("Chỉ lần chấm sai mới ghi gợi ý sửa lỗi.")
        if self.feedback_error_type is not None and self.feedback_level_shown is None:
            raise ValueError("Cần mức hiển thị khi ghi loại gợi ý.")
        return self


class SubmitAttempt(RunAccess):
    observation: Observation


class SkipItem(RunAccess):
    client_id: UUID
    revision: int = Field(ge=0)
    item_id: int
    exception: Literal["observation_rejected", "save_conflict", "save_failed"] | None = None


async def participant_for(code: str, db: AsyncSession) -> StudyParticipant:
    participant = await db.scalar(
        select(StudyParticipant).where(StudyParticipant.access_digest == access_digest(code))
    )
    if participant is None:
        raise HTTPException(404, "Mã tham gia chưa đúng. Hãy kiểm tra lại với người điều phối.")
    return participant


async def current_run(participant: StudyParticipant, db: AsyncSession):
    return await db.scalar(
        select(StudyRun)
        .where(StudyRun.participant_code == participant.code, StudyRun.helpfulness.is_(None))
        .order_by(StudyRun.run_order)
        .limit(1)
    )


async def owned_run(payload: RunAccess, db: AsyncSession):
    participant = await participant_for(payload.code, db)
    run = await db.get(StudyRun, payload.run_id)
    if run is None or run.participant_code != participant.code:
        raise HTTPException(404, "Không tìm thấy lượt test.")
    return participant, run


async def ungraded_attempt_count(db: AsyncSession, run_id: int, item_id: int) -> int:
    return await db.scalar(select(func.count()).select_from(StudyAttempt).where(
        StudyAttempt.run_id == run_id,
        StudyAttempt.item_id == item_id,
        StudyAttempt.valid_number.is_(None),
    ))


async def practiced_item_types(db: AsyncSession, run_id: int) -> list[str]:
    rows = await db.execute(
        select(LessonItem.item_type, StudyAttempt.result)
        .join(LessonItem, LessonItem.id == StudyAttempt.item_id)
        .where(StudyAttempt.run_id == run_id)
    )
    practiced = {kind for kind, result in rows if result["observation"].get("status") != "skipped"}
    return [kind for kind in ("static", "dynamic") if kind in practiced]


async def state(participant: StudyParticipant, db: AsyncSession):
    run = await current_run(participant, db)
    if run is None:
        adaptive_order = await db.scalar(select(StudyRun.run_order).where(
            StudyRun.participant_code == participant.code, StudyRun.condition == "adaptive",
        ))
        return {
            "participant": participant.code, "phase": "done",
            "profile_complete": participant.profile is not None,
            "questionnaire_submitted": participant.questionnaire is not None,
            "adaptive_run_order": adaptive_order,
        }
    item = None
    preferences = await study_sign_preferences(db) if run.started_at and not run.ended_at else {}
    while run.ended_at is None:
        item = await db.get(LessonItem, run.item_ids[run.item_index])
        exclusion = None
        if item is not None:
            label = study_label(item)
            if label is None:
                exclusion = "outside_lesson_catalog"
            elif not study_sign_enabled(label, preferences):
                exclusion = "excluded_study_letter" if label in DISABLED_BY_DEFAULT else "disabled_study_sign"
        if exclusion and run.started_at:
            observation = Observation(
                client_id=uuid5(NAMESPACE_URL, f"signora:catalog-exclusion:{run.id}:{run.revision}"),
                revision=run.revision, item_id=item.id, status="skipped",
            )
            await persist_attempt(participant, run, observation, db, skip_exception=exclusion)
            await db.refresh(run)
            item = None
            continue
        if item is None or not item.is_active:
            raise HTTPException(409, "Ký hiệu của lượt test không còn khả dụng. Hãy báo điều phối viên.")
        break
    return {
        "participant": participant.code,
        "profile_complete": participant.profile is not None,
        "phase": "survey" if run.ended_at else "practice" if run.started_at else "ready",
        "run_id": run.id,
        "run_order": run.run_order,
        "condition": run.condition,
        "revision": run.revision,
        "item_id": item.id if item else None,
        "lesson_id": item.lesson_id if item else None,
        "item_number": run.item_index + 1,
        "item_count": len(run.item_ids),
        "valid_count": run.valid_count,
        "ungraded_count": await ungraded_attempt_count(db, run.id, item.id) if item else 0,
        "survey_item_types": await practiced_item_types(db, run.id) if run.ended_at else [],
        "history": run.history,
    }


@router.post("/resume")
async def resume(payload: Access, db: AsyncSession = Depends(get_db)):
    return await state(await participant_for(payload.code, db), db)


@router.post("/enroll")
async def enroll(payload: Enrollment, db: AsyncSession = Depends(get_db)):
    participant = await participant_for(payload.code, db)
    if participant.profile is None:
        await db.execute(
            update(StudyParticipant).where(StudyParticipant.code == participant.code, StudyParticipant.profile.is_(None))
            .values(profile=payload.model_dump(exclude={"code"}))
            .execution_options(synchronize_session=False)
        )
        await db.commit()
        await db.refresh(participant)
    return await state(participant, db)


@router.post("/questionnaire")
async def questionnaire(payload: FinalSurvey, db: AsyncSession = Depends(get_db)):
    participant = await participant_for(payload.code, db)
    unfinished = await db.scalar(select(StudyRun.id).where(
        StudyRun.participant_code == participant.code, StudyRun.ended_at.is_(None),
    ).limit(1))
    if unfinished is not None:
        raise HTTPException(409, "Hãy hoàn thành cả hai bộ trước khi trả lời khảo sát.")
    comment = payload.comment.strip()
    if payload.answers or comment:
        questionnaire = {"_version": payload.version, **payload.answers}
        if comment:
            questionnaire["_comment"] = comment
        participant.questionnaire = questionnaire
        await db.commit()
    return {"ok": True}


@router.post("/start")
async def start(payload: RunAccess, db: AsyncSession = Depends(get_db)):
    participant, run = await owned_run(payload, db)
    active = await current_run(participant, db)
    if active is None or active.id != run.id:
        raise HTTPException(409, "Lượt test này đã qua hoặc chưa đến lượt.")
    await db.execute(
        update(StudyRun)
        .where(StudyRun.id == run.id, StudyRun.started_at.is_(None))
        .values(started_at=datetime.utcnow())
    )
    await db.commit()
    await db.refresh(run)
    return await state(participant, db)


@router.post("/attempt")
async def record_attempt(payload: SubmitAttempt, db: AsyncSession = Depends(get_db)):
    return await save_attempt(payload, payload.observation, db)


@router.post("/skip")
async def skip_item(payload: SkipItem, db: AsyncSession = Depends(get_db)):
    observation = Observation(
        client_id=payload.client_id, revision=payload.revision, item_id=payload.item_id, status="skipped",
    )
    return await save_attempt(payload, observation, db, skip_exception=payload.exception)


async def save_attempt(payload: RunAccess, observation: Observation, db: AsyncSession, *, skip_exception=None):
    participant, run = await owned_run(payload, db)
    return await persist_attempt(participant, run, observation, db, skip_exception=skip_exception)


async def persist_attempt(participant, run, observation: Observation, db: AsyncSession, *, skip_exception=None):
    run_id = run.id
    client_id = str(observation.client_id)
    result = observation.model_dump(mode="json", exclude={"client_id"})
    if skip_exception is not None:
        result["skip_exception"] = skip_exception
    existing = await db.get(StudyAttempt, client_id)
    if existing is not None:
        if existing.run_id != run.id or existing.result["observation"] != result:
            raise HTTPException(409, "Mã lần thử đã được dùng cho dữ liệu khác.")
        return existing.result["receipt"]

    active = await current_run(participant, db)
    if (
        active is None or active.id != run.id or not run.started_at or run.ended_at
        or run.revision != observation.revision or run.item_ids[run.item_index] != observation.item_id
    ):
        raise HTTPException(409, "Lượt luyện đã thay đổi. Hãy tải lại để tiếp tục.")
    if run.condition == "fixed" and observation.feedback_level_shown not in (None, 1):
        raise HTTPException(422, "Lượt Fixed chỉ dùng feedback mức 1.")

    skipped = observation.status == "skipped"
    valid = observation.is_correct is not None
    valid_number = run.valid_count + 1 if valid else None
    item_finished = skipped or observation.is_correct is True or valid_number == MAX_VALID_ATTEMPTS
    run_finished = item_finished and run.item_index + 1 == len(run.item_ids)
    receipt = {
        "attempt_no": valid_number,
        "revision": run.revision + 1,
        "item_finished": item_finished,
    }
    next_count = 0 if item_finished else run.valid_count + int(valid)
    next_history = {} if item_finished else result["history"] if valid else run.history
    updated = await db.execute(
        update(StudyRun)
        .where(StudyRun.id == run.id, StudyRun.revision == observation.revision, StudyRun.ended_at.is_(None))
        .values(
            revision=receipt["revision"],
            item_index=run.item_index + int(item_finished),
            valid_count=next_count,
            history=next_history,
            ended_at=datetime.utcnow() if run_finished else None,
        )
    )
    if updated.rowcount != 1:
        await db.rollback()
        existing = await db.get(StudyAttempt, client_id)
        if existing and existing.run_id == run_id and existing.result["observation"] == result:
            return existing.result["receipt"]
        raise HTTPException(409, "Lượt luyện đã thay đổi. Hãy tải lại để tiếp tục.")
    db.add(StudyAttempt(
        client_id=client_id,
        run_id=run.id,
        sequence=receipt["revision"],
        item_id=observation.item_id,
        valid_number=valid_number,
        result={"observation": result, "receipt": receipt},
    ))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = await db.get(StudyAttempt, client_id)
        if existing and existing.run_id == run_id and existing.result["observation"] == result:
            return existing.result["receipt"]
        if existing:
            raise HTTPException(409, "Mã lần thử đã được dùng cho dữ liệu khác.")
        raise
    return receipt


@router.post("/survey")
async def survey(payload: Survey, db: AsyncSession = Depends(get_db)):
    participant, run = await owned_run(payload, db)
    if run.ended_at is None:
        raise HTTPException(409, "Hãy hoàn thành lượt luyện trước khi đánh giá.")
    ratings = {kind: value.model_dump(exclude_none=True) for kind, value in payload.ratings_by_type.items()}
    ratings = {kind: value for kind, value in ratings.items() if value}
    if ratings and not ratings.keys() <= set(await practiced_item_types(db, run.id)):
        raise HTTPException(422, "Chỉ đánh giá loại ký hiệu bạn đã luyện trong lượt này.")
    await db.execute(
        update(StudyRun)
        .where(StudyRun.id == run.id, StudyRun.helpfulness.is_(None))
        .values(helpfulness=payload.helpfulness, ratings_by_type=ratings or None)
    )
    await db.commit()
    return await state(participant, db)
