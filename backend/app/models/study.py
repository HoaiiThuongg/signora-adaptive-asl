from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import mapped_column

from app.models.base import Base


class StudyParticipant(Base):
    __tablename__ = "study_participants"

    code = mapped_column(String(32), primary_key=True)
    access_digest = mapped_column(String(64), unique=True, nullable=False)
    profile = mapped_column(JSON, nullable=True)
    questionnaire = mapped_column(JSON, nullable=True)


class StudyRun(Base):
    __tablename__ = "study_runs"
    __table_args__ = (
        UniqueConstraint("participant_code", "run_order"),
        UniqueConstraint("participant_code", "condition"),
    )

    id = mapped_column(Integer, primary_key=True)
    participant_code = mapped_column(ForeignKey("study_participants.code"), nullable=False)
    run_order = mapped_column(Integer, nullable=False)
    condition = mapped_column(String(10), nullable=False)
    sign_set = mapped_column(String(10), nullable=False)
    item_ids = mapped_column(JSON, nullable=False)
    started_at = mapped_column(DateTime, nullable=True)
    ended_at = mapped_column(DateTime, nullable=True)
    helpfulness = mapped_column(Integer, nullable=True)
    ratings_by_type = mapped_column(JSON, nullable=True)
    revision = mapped_column(Integer, nullable=False, default=0)
    item_index = mapped_column(Integer, nullable=False, default=0)
    valid_count = mapped_column(Integer, nullable=False, default=0)
    history = mapped_column(JSON, nullable=False, default=dict)


class StudyAttempt(Base):
    __tablename__ = "study_attempts"
    __table_args__ = (UniqueConstraint("run_id", "sequence"),)

    client_id = mapped_column(String(36), primary_key=True)
    run_id = mapped_column(ForeignKey("study_runs.id"), nullable=False)
    sequence = mapped_column(Integer, nullable=False)
    item_id = mapped_column(ForeignKey("lesson_items.id"), nullable=False)
    valid_number = mapped_column(Integer, nullable=True)
    result = mapped_column(JSON, nullable=False)
    created_at = mapped_column(DateTime, server_default=func.now(), nullable=False)
