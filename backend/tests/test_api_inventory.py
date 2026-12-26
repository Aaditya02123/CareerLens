"""Keep the reviewed endpoint inventory in step with the mounted application."""
from pathlib import Path
import re

from app.main import app


def test_documented_api_surface():
    inventory = Path(__file__).resolve().parents[2] / "docs" / "api-inventory.md"
    documented = re.findall(r"^\| `([^`]+)` \|", inventory.read_text(encoding="utf-8"), re.M)
    operations = [
        f"{method.upper()} {path}"
        for path, methods in app.openapi()["paths"].items()
        for method in methods
    ]
    assert sorted(documented) == sorted(operations)
