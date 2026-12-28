from app.services.llm.observability import GenerationFailureCategory


class AIConfigurationError(RuntimeError):
    """Raised when AI configuration is invalid."""


class AIProviderError(RuntimeError):
    """Raised when AI returns an unusable response."""

    def __init__(self, message: str, *, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


class AIProviderUnavailableError(AIProviderError):
    """Raised when the AI service cannot be reached."""

    failure_category = GenerationFailureCategory.PROVIDER_UNAVAILABLE


class AITimeoutError(AIProviderError):
    """Raised when an AI request exceeds its timeout."""

    failure_category = GenerationFailureCategory.PROVIDER_TIMEOUT
