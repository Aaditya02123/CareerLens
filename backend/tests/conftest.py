import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests" / "interview_eval"))

# Provide a safe in-memory fallback for test collection and unit tests
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
