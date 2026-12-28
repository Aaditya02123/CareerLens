from fastapi import APIRouter, Depends, HTTPException
from pathlib import Path
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.database import get_db

router = APIRouter()
HEAD = ScriptDirectory(str(Path(__file__).resolve().parents[2] / "alembic")).get_current_head()


@router.get("/health")
def health_check() -> dict[str, str]:
    """Report that the API is available."""
    return {"status": "healthy"}


@router.get("/ready")
def ready(db=Depends(get_db)):
    """Fail closed during a migration or database outage. Providers are optional."""
    try:
        if db.scalar(text("SELECT version_num FROM alembic_version")) == HEAD:
            return {"status": "ready"}
    except SQLAlchemyError:
        db.rollback()
    raise HTTPException(503, "Database or migration unavailable.")
