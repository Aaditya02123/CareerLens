from sqlalchemy import ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Task(Base):
    __tablename__ = "background_tasks"
    __table_args__ = (
        Index("uq_task_processing_owner", "owner", unique=True,
              postgresql_where=text("state = 'processing'"), sqlite_where=text("state = 'processing'")),
        Index("ix_task_ready", "state", "due"),
        Index("ix_task_history", "owner", "created"),
        Index("ix_task_duplicate", "owner", "fingerprint", unique=True),
    )

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    owner: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    resume_id: Mapped[int | None] = mapped_column(ForeignKey("resumes.id", ondelete="CASCADE"), index=True)
    sid: Mapped[str | None] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(24))
    state: Mapped[str] = mapped_column(String(16))
    fingerprint: Mapped[str | None] = mapped_column(String(64))
    payload: Mapped[str | None] = mapped_column(Text)
    result: Mapped[str | None] = mapped_column(Text)
    created: Mapped[int]
    due: Mapped[int]
    finished: Mapped[int | None] = mapped_column(index=True)
    attempts: Mapped[int]
    error: Mapped[str | None] = mapped_column(String(180))
