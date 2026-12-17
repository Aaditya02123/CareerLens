from collections.abc import Mapping

from dataclasses import dataclass

from app.services.skill_normalizer import SKILL_NORMALIZATION_MAP

from app.data.learning_resource_catalog import normalize_skill_key


@dataclass(frozen=True)
class LearningEffortEstimate:
    """Curated effort ranges for partial and missing skill gaps."""

    partial_min_hours: int
    partial_max_hours: int
    missing_min_hours: int
    missing_max_hours: int


LEARNING_EFFORT_CATALOG: dict[str, LearningEffortEstimate] = {
    # Focused hours to complete and explain a small practical task.
    # Each row gives partial min/max followed by missing min/max.
    "python": LearningEffortEstimate(4, 8, 12, 20),
    "java": LearningEffortEstimate(8, 14, 24, 40),
    "javascript": LearningEffortEstimate(6, 12, 18, 32),
    "typescript": LearningEffortEstimate(4, 8, 12, 20),
    "sql": LearningEffortEstimate(3, 6, 10, 16),
    "c": LearningEffortEstimate(8, 16, 24, 40),
    "c++": LearningEffortEstimate(12, 20, 36, 60),
    "c#": LearningEffortEstimate(7, 14, 22, 36),
    "go": LearningEffortEstimate(5, 10, 16, 28),
    "rust": LearningEffortEstimate(12, 20, 36, 60),

    "react": LearningEffortEstimate(4, 8, 12, 20),
    "next.js": LearningEffortEstimate(5, 10, 16, 26),
    "angular": LearningEffortEstimate(8, 14, 24, 40),
    "vue.js": LearningEffortEstimate(4, 8, 12, 20),
    "tailwind css": LearningEffortEstimate(2, 4, 6, 10),
    "fastapi": LearningEffortEstimate(4, 8, 12, 20),
    "django": LearningEffortEstimate(7, 12, 20, 32),
    "flask": LearningEffortEstimate(3, 6, 8, 14),
    "sqlalchemy": LearningEffortEstimate(4, 8, 12, 20),
    "pydantic": LearningEffortEstimate(2, 4, 6, 10),
    "node.js": LearningEffortEstimate(5, 10, 16, 28),
    "express.js": LearningEffortEstimate(3, 6, 8, 14),
    "rest api": LearningEffortEstimate(3, 6, 8, 14),
    "graphql": LearningEffortEstimate(4, 8, 12, 20),

    "postgresql": LearningEffortEstimate(3, 6, 8, 14),
    "mysql": LearningEffortEstimate(3, 6, 8, 14),
    "mongodb": LearningEffortEstimate(4, 8, 12, 20),
    "redis": LearningEffortEstimate(3, 6, 8, 14),
    "faiss": LearningEffortEstimate(4, 8, 12, 20),
    "docker": LearningEffortEstimate(3, 6, 8, 14),
    "kubernetes": LearningEffortEstimate(10, 18, 28, 48),
    "ci/cd": LearningEffortEstimate(4, 8, 12, 20),
    "github actions": LearningEffortEstimate(2, 5, 7, 12),
    "linux": LearningEffortEstimate(5, 10, 16, 28),
    "aws": LearningEffortEstimate(10, 18, 30, 50),
    "azure": LearningEffortEstimate(10, 18, 30, 50),
    "google cloud": LearningEffortEstimate(10, 18, 30, 50),

    "machine learning": LearningEffortEstimate(8, 14, 25, 40),
    "deep learning": LearningEffortEstimate(14, 24, 40, 65),
    "natural language processing": LearningEffortEstimate(10, 18, 30, 50),
    "computer vision": LearningEffortEstimate(12, 20, 35, 55),
    "tensorflow": LearningEffortEstimate(6, 12, 18, 30),
    "pytorch": LearningEffortEstimate(6, 12, 18, 30),
    "langchain": LearningEffortEstimate(4, 8, 12, 20),
    "llm": LearningEffortEstimate(8, 16, 24, 40),
    "rag": LearningEffortEstimate(7, 14, 20, 36),

    "pytest": LearningEffortEstimate(2, 5, 7, 12),
    "playwright": LearningEffortEstimate(4, 8, 12, 20),
    "vitest": LearningEffortEstimate(2, 5, 7, 12),
    "git": LearningEffortEstimate(1, 3, 4, 8),
    "github": LearningEffortEstimate(1, 3, 4, 8),
}


class LearningEffortCatalogValidationError(ValueError):
    """Raised when the effort catalog contains invalid data."""


def validate_learning_effort_catalog(
    catalog: Mapping[str, LearningEffortEstimate] = (
        LEARNING_EFFORT_CATALOG
    ),
) -> None:
    """Validate catalog keys, ranges, and partial/missing ordering."""
    for catalog_key, estimate in catalog.items():
        if not isinstance(catalog_key, str):
            raise LearningEffortCatalogValidationError(
                "Catalog keys must be strings."
            )

        if not catalog_key.strip():
            raise LearningEffortCatalogValidationError(
                "Catalog keys must not be empty."
            )

        if normalize_skill_key(catalog_key) != catalog_key:
            raise LearningEffortCatalogValidationError(
                f"Catalog key is not normalized: {catalog_key!r}"
            )

        if not isinstance(estimate, LearningEffortEstimate):
            raise LearningEffortCatalogValidationError(
                f"Catalog value for {catalog_key!r} must be a "
                "LearningEffortEstimate."
            )

        values = {
            "partial_min_hours": estimate.partial_min_hours,
            "partial_max_hours": estimate.partial_max_hours,
            "missing_min_hours": estimate.missing_min_hours,
            "missing_max_hours": estimate.missing_max_hours,
        }

        for field_name, value in values.items():
            if (
                isinstance(value, bool)
                or not isinstance(value, int)
                or value <= 0
            ):
                raise LearningEffortCatalogValidationError(
                    f"{field_name} for {catalog_key!r} must be "
                    "a positive integer."
                )

        if estimate.partial_min_hours > estimate.partial_max_hours:
            raise LearningEffortCatalogValidationError(
                f"Partial minimum hours exceed the maximum for "
                f"{catalog_key!r}."
            )

        if estimate.missing_min_hours > estimate.missing_max_hours:
            raise LearningEffortCatalogValidationError(
                f"Missing minimum hours exceed the maximum for "
                f"{catalog_key!r}."
            )

        if estimate.partial_max_hours >= estimate.missing_min_hours:
            raise LearningEffortCatalogValidationError(
                f"Partial effort must be lower than missing effort "
                f"for {catalog_key!r}."
            )


def get_learning_effort_estimate(
    skill: str,
) -> LearningEffortEstimate | None:
    """Return the normalized skill's estimate, if one is cataloged."""
    key = normalize_skill_key(skill)
    return LEARNING_EFFORT_CATALOG.get(SKILL_NORMALIZATION_MAP.get(key, key).casefold())