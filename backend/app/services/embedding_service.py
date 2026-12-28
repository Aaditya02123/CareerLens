from functools import lru_cache

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from sentence_transformers import SentenceTransformer


MODEL_NAME = "all-MiniLM-L6-v2"


@lru_cache(maxsize=1)
def _get_model() -> "SentenceTransformer":
    """Load and cache the embedding model."""
    from sentence_transformers import SentenceTransformer
    try:
        return SentenceTransformer(MODEL_NAME, local_files_only=True)
    except Exception:
        return SentenceTransformer(MODEL_NAME)


@lru_cache(maxsize=1024)
def _embed_text_cached(model_name: str, text: str) -> tuple[float, ...]:
    """Compute and cache normalized immutable embedding tuples by model + content."""
    embedding = _get_model().encode(
        text,
        normalize_embeddings=False,
    )
    return tuple(float(value) for value in embedding.tolist())


def embed_text(text: str) -> list[float]:
    """Convert text into a cached sentence-transformer embedding."""
    return list(_embed_text_cached(MODEL_NAME, text))