from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Privacy(Base):
    __tablename__ = "privacy_preferences"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    external_ai: Mapped[bool]
    repository_ai: Mapped[bool]
    audio: Mapped[bool]
    updated: Mapped[int]
    expires: Mapped[int]
    retention_days: Mapped[int]


class PendingRemoval(Base):
    __tablename__ = "pending_removals"
    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    provider: Mapped[str] = mapped_column(String(24), primary_key=True)
    due: Mapped[int] = mapped_column(index=True)
