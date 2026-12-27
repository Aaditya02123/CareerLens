from __future__ import annotations

import json
import logging
import os
import time
from typing import Any, Literal
from urllib import error, request

from app.core.outbound import read_text
from app.services.privacy_service import open_model as open_provider
from app.services.llm.boundary import evidence_policy
from app.services.llm.generator import LLMGenerationProvider
from app.services.llm.observability import (
    remaining_generation_seconds,
    GenerationFailureCategory,
    classify_generation_error,
    elapsed_ms,
    log_generation_event,
)
from app.services.llm.ollama_generator import (
    OllamaConfigurationError,
    OllamaGenerationProvider,
    OllamaProviderError,
    OllamaProviderUnavailableError,
    OllamaTimeoutError,
)

_LOGGER = logging.getLogger("app.llm")

GEMINI_OPENAI_CHAT_URL = (
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
)
GROQ_OPENAI_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"

DEFAULT_GEMINI_REASONING_MODEL = "gemini-2.5-flash"
DEFAULT_GEMINI_FAST_MODEL = "gemini-2.5-flash-lite"
DEFAULT_GROQ_REASONING_MODEL = "llama-3.3-70b-versatile"
DEFAULT_GROQ_FAST_MODEL = "llama-3.1-8b-instant"


class OpenAICompatibleConfigurationError(OllamaConfigurationError):
    """Raised when an OpenAI-compatible provider configuration is invalid."""


class OpenAICompatibleProviderError(OllamaProviderError):
    """Raised when an OpenAI-compatible LLM provider returns an error."""


class OpenAICompatibleGenerationProvider:
    """OpenAI-compatible chat-completions provider using Python stdlib HTTP."""

    def __init__(
        self,
        *,
        api_url: str,
        model: str,
        api_key: str = "",
        provider_label: str = "openai_compatible",
        timeout_seconds: float = 45.0,
        temperature: float = 0.2,
    ) -> None:
        self.api_url = api_url.strip()
        self.model = model.strip()
        self.api_key = api_key.strip()
        self.provider_label = provider_label
        self.timeout_seconds = timeout_seconds
        self.temperature = temperature

        if not self.api_url:
            raise OpenAICompatibleConfigurationError(
                "LLM_API_URL must not be empty."
            )
        if not self.model:
            raise OpenAICompatibleConfigurationError(
                "LLM_MODEL must not be empty."
            )

    def _send_completion(
        self,
        *,
        system_prompt: str,
        prompt: str,
        use_json_object: bool,
    ) -> str:
        payload: dict[str, Any] = {
            "model": self.model,
            "temperature": self.temperature,
            "messages": [
                {"role": "system", "content": evidence_policy(system_prompt)},
                {"role": "user", "content": prompt},
            ],
        }
        if use_json_object:
            payload["response_format"] = {"type": "json_object"}

        headers: dict[str, str] = {
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

        http_request = request.Request(
            self.api_url,
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )

        provider_started_at = time.perf_counter()
        try:
            with open_provider(
                http_request,
                timeout=remaining_generation_seconds(self.timeout_seconds),
            ) as response:
                raw_body = read_text(response)
        except error.HTTPError as exc:
            status_code = getattr(exc, "code", None)
            if use_json_object and status_code in {400, 422}:
                return self._send_completion(
                    system_prompt=system_prompt,
                    prompt=prompt,
                    use_json_object=False,
                )
            log_generation_event(
                event="llm_provider_request",
                success=False,
                provider=self,
                failure_category=GenerationFailureCategory.PROVIDER_HTTP_ERROR,
                provider_http_status=status_code,
                provider_wait_ms=elapsed_ms(provider_started_at),
            )
            raise OpenAICompatibleProviderError(
                f"{self.provider_label} returned HTTP {status_code}.",
                status_code=status_code,
            ) from exc
        except error.URLError as exc:
            reason = getattr(exc, "reason", None)
            if isinstance(reason, TimeoutError):
                timeout_err = OllamaTimeoutError(
                    f"{self.provider_label} request timed out."
                )
                log_generation_event(
                    event="llm_provider_request",
                    success=False,
                    provider=self,
                    failure_category=GenerationFailureCategory.PROVIDER_TIMEOUT,
                    provider_wait_ms=elapsed_ms(provider_started_at),
                )
                raise timeout_err from exc
            log_generation_event(
                event="llm_provider_request",
                success=False,
                provider=self,
                failure_category=GenerationFailureCategory.PROVIDER_UNAVAILABLE,
                provider_wait_ms=elapsed_ms(provider_started_at),
            )
            raise OllamaProviderUnavailableError(
                f"{self.provider_label} could not be reached."
            ) from exc
        except TimeoutError as exc:
            log_generation_event(
                event="llm_provider_request",
                success=False,
                provider=self,
                failure_category=GenerationFailureCategory.PROVIDER_TIMEOUT,
                provider_wait_ms=elapsed_ms(provider_started_at),
            )
            raise OllamaTimeoutError(
                f"{self.provider_label} request timed out."
            ) from exc

        try:
            parsed = json.loads(raw_body)
            content = parsed["choices"][0]["message"]["content"]
            if isinstance(content, list):
                content = "".join(
                    part.get("text", "")
                    for part in content
                    if isinstance(part, dict)
                )
        except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
            log_generation_event(
                event="llm_provider_request",
                success=False,
                provider=self,
                failure_category=GenerationFailureCategory.MALFORMED_JSON,
                provider_wait_ms=elapsed_ms(provider_started_at),
            )
            raise OpenAICompatibleProviderError(
                f"{self.provider_label} returned an invalid response payload."
            ) from exc

        if not isinstance(content, str) or not content.strip():
            log_generation_event(
                event="llm_provider_request",
                success=False,
                provider=self,
                failure_category=GenerationFailureCategory.UNKNOWN_GENERATION_ERROR,
                provider_wait_ms=elapsed_ms(provider_started_at),
            )
            raise OpenAICompatibleProviderError(
                f"{self.provider_label} returned empty text."
            )

        log_generation_event(
            event="llm_provider_request",
            success=True,
            provider=self,
            provider_wait_ms=elapsed_ms(provider_started_at),
        )
        return content.strip()

    def generate(self, system_prompt: str, prompt: str) -> str:
        """Generate free-form or prompt-instructed JSON text."""
        return self._send_completion(
            system_prompt=system_prompt,
            prompt=prompt,
            use_json_object=False,
        )

    def generate_structured(
        self,
        *,
        system_prompt: str,
        prompt: str,
        response_schema: dict[str, Any],
    ) -> str:
        """Request JSON-object constrained completion with schema instruction."""
        schema_note = json.dumps(response_schema, ensure_ascii=False)
        augmented_system = (
            f"{system_prompt}\n\n"
            "Strictly match this JSON Schema and return one valid JSON object only:\n"
            f"{schema_note}"
        )
        return self._send_completion(
            system_prompt=augmented_system,
            prompt=prompt,
            use_json_object=True,
        )


class FallbackChainGenerationProvider:
    """Try an ordered chain of LLM providers before raising."""

    def __init__(self, providers: list[LLMGenerationProvider]) -> None:
        if not providers:
            raise OllamaConfigurationError(
                "FallbackChainGenerationProvider requires at least one provider."
            )
        self.providers = providers
        self.model = getattr(providers[0], "model", "multi-provider")

    def _run_chain(self, method_name: str, **kwargs: Any) -> str:
        last_error: Exception | None = None
        for index, provider in enumerate(self.providers):
            try:
                if method_name == "generate_structured":
                    structured_fn = getattr(provider, "generate_structured", None)
                    if callable(structured_fn):
                        return structured_fn(**kwargs)
                    return provider.generate(
                        system_prompt=kwargs["system_prompt"],
                        prompt=kwargs["prompt"],
                    )
                return provider.generate(
                    system_prompt=kwargs["system_prompt"],
                    prompt=kwargs["prompt"],
                )
            except Exception as exc:
                last_error = exc
                category = classify_generation_error(exc)
                _LOGGER.warning(
                    "LLM provider %s failed (%s); %s",
                    type(provider).__name__,
                    category.value,
                    "trying next configured fallback provider."
                    if index + 1 < len(self.providers)
                    else "no remaining LLM providers.",
                )
        assert last_error is not None
        raise last_error

    def generate(self, system_prompt: str, prompt: str) -> str:
        return self._run_chain(
            "generate",
            system_prompt=system_prompt,
            prompt=prompt,
        )

    def generate_structured(
        self,
        *,
        system_prompt: str,
        prompt: str,
        response_schema: dict[str, Any],
    ) -> str:
        return self._run_chain(
            "generate_structured",
            system_prompt=system_prompt,
            prompt=prompt,
            response_schema=response_schema,
        )


def _pick_model(
    *,
    task: Literal["reasoning", "fast"],
    explicit_reasoning: str,
    explicit_fast: str,
    default_reasoning: str,
    default_fast: str,
) -> str:
    if task == "fast":
        return explicit_fast or explicit_reasoning or default_fast
    return explicit_reasoning or default_reasoning


def build_configured_providers(
    task: Literal["reasoning", "fast"] = "reasoning",
) -> list[LLMGenerationProvider]:
    """Build ordered LLM providers from environment variables (zero-cost friendly)."""
    provider_mode = os.getenv("LLM_PROVIDER", "auto").strip().lower()
    if provider_mode == "ollama":
        return [OllamaGenerationProvider()]

    candidates: list[LLMGenerationProvider] = []

    llm_api_url = os.getenv("LLM_API_URL", "").strip()
    llm_api_key = os.getenv("LLM_API_KEY", "").strip()
    llm_model = os.getenv("LLM_MODEL", "").strip()
    llm_fast_model = os.getenv("LLM_FAST_MODEL", "").strip()

    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()

    # 1. Explicit OpenAI-compatible primary (supports AI Studio, Groq, OpenRouter, local proxy)
    if llm_api_url or (llm_api_key and provider_mode in {"auto", "openai_compatible"}):
        resolved_url = llm_api_url or GEMINI_OPENAI_CHAT_URL
        resolved_model = _pick_model(
            task=task,
            explicit_reasoning=llm_model,
            explicit_fast=llm_fast_model,
            default_reasoning=DEFAULT_GEMINI_REASONING_MODEL,
            default_fast=DEFAULT_GEMINI_FAST_MODEL,
        )
        candidates.append(
            OpenAICompatibleGenerationProvider(
                api_url=resolved_url,
                api_key=llm_api_key,
                model=resolved_model,
                provider_label="primary_openai_compatible",
            )
        )

    # 2. Dedicated Google AI Studio Free Tier (GEMINI_API_KEY)
    if gemini_key and (
        provider_mode in {"auto", "gemini"} or not llm_api_url
    ):
        already_same = any(
            isinstance(p, OpenAICompatibleGenerationProvider)
            and p.api_url == GEMINI_OPENAI_CHAT_URL
            and p.api_key == gemini_key
            for p in candidates
        )
        if not already_same:
            candidates.append(
                OpenAICompatibleGenerationProvider(
                    api_url=GEMINI_OPENAI_CHAT_URL,
                    api_key=gemini_key,
                    model=_pick_model(
                        task=task,
                        explicit_reasoning=os.getenv("GEMINI_MODEL", "").strip(),
                        explicit_fast=os.getenv("GEMINI_FAST_MODEL", "").strip(),
                        default_reasoning=DEFAULT_GEMINI_REASONING_MODEL,
                        default_fast=DEFAULT_GEMINI_FAST_MODEL,
                    ),
                    provider_label="gemini_ai_studio_free",
                )
            )

    # 3. Dedicated Groq Free Tier (GROQ_API_KEY)
    if groq_key and provider_mode in {"auto", "groq", "gemini"}:
        candidates.append(
            OpenAICompatibleGenerationProvider(
                api_url=GROQ_OPENAI_CHAT_URL,
                api_key=groq_key,
                model=_pick_model(
                    task=task,
                    explicit_reasoning=os.getenv("GROQ_MODEL", "").strip(),
                    explicit_fast=os.getenv("GROQ_FAST_MODEL", "").strip(),
                    default_reasoning=DEFAULT_GROQ_REASONING_MODEL,
                    default_fast=DEFAULT_GROQ_FAST_MODEL,
                ),
                provider_label="groq_free_tier",
            )
        )

    # 4. Secondary explicit fallback endpoint
    fallback_url = os.getenv("LLM_FALLBACK_API_URL", "").strip()
    fallback_key = os.getenv("LLM_FALLBACK_API_KEY", "").strip()
    fallback_model = os.getenv("LLM_FALLBACK_MODEL", "").strip()
    if fallback_url and fallback_model:
        candidates.append(
            OpenAICompatibleGenerationProvider(
                api_url=fallback_url,
                api_key=fallback_key,
                model=fallback_model,
                provider_label="secondary_openai_compatible",
            )
        )

    # 5. Local Ollama as free private fallback (unless strictly disabled)
    if os.getenv("OLLAMA_ENABLED", "true").strip().lower() != "false":
        candidates.append(OllamaGenerationProvider())

    if not candidates:
        candidates.append(OllamaGenerationProvider())

    return candidates


def get_generation_provider(
    task: Literal["reasoning", "fast"] = "reasoning",
) -> LLMGenerationProvider:
    """Return the single provider or FallbackChainGenerationProvider for the task."""
    providers = build_configured_providers(task=task)
    if len(providers) == 1:
        return providers[0]
    return FallbackChainGenerationProvider(providers)


def describe_configured_providers() -> list[dict[str, str]]:
    """Return safe, non-secret metadata for active LLM providers."""
    providers = build_configured_providers(task="reasoning")
    summary: list[dict[str, str]] = []
    for provider in providers:
        summary.append(
            {
                "type": type(provider).__name__,
                "label": getattr(provider, "provider_label", "ollama_local"),
                "model": getattr(provider, "model", "unknown"),
            }
        )
    return summary
