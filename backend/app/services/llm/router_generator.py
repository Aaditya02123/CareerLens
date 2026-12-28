from __future__ import annotations

import json
import os
import time
from typing import Any
from urllib.parse import urlsplit
from urllib import error, request

from app.services.usage import provider_counts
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
from app.services.llm.ollama_generator import OllamaGenerationProvider
from app.services.llm.errors import (
    AIConfigurationError, AIProviderError, AIProviderUnavailableError, AITimeoutError,
)
from app.services.llm.routing import FallbackChainGenerationProvider, availability
from app.services.llm.policies import POLICIES, setting

GEMINI_OPENAI_CHAT_URL = (
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
)
GROQ_OPENAI_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"

DEFAULT_GEMINI_REASONING_MODEL = "gemini-3.6-flash"
DEFAULT_GEMINI_FAST_MODEL = "gemini-3.5-flash-lite"
DEFAULT_GROQ_REASONING_MODEL = "openai/gpt-oss-120b"
DEFAULT_GROQ_FAST_MODEL = "openai/gpt-oss-20b"


class OpenAICompatibleConfigurationError(AIConfigurationError):
    """Raised when an OpenAI-compatible provider configuration is invalid."""


class OpenAICompatibleProviderError(AIProviderError):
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
        if getattr(self, "max_tokens", None):
            payload["max_tokens"] = self.max_tokens
        if use_json_object and getattr(self, "json_mode", True):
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
                timeout_err = AITimeoutError(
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
            raise AIProviderUnavailableError(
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
            raise AITimeoutError(
                f"{self.provider_label} request timed out."
            ) from exc

        try:
            parsed = json.loads(raw_body)
            counts = parsed.get("usage") if isinstance(parsed, dict) else None
            if isinstance(counts, dict):
                getattr(self, "usage_counts", {}).update(provider_counts(
                    counts.get("prompt_tokens"), counts.get("completion_tokens")))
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


def env(name):
    return os.getenv(name, "").strip()


def enabled(name):
    return env(name).lower() not in {"0", "false", "off", "no"}


def _order(operation):
    configured = env(f"AI_{operation.upper()}_PROVIDERS") or env("LLM_PROVIDER") or "auto"
    aliases = {"openai": "openai_compatible", "local": "ollama"}
    if configured.lower() == "auto":
        return ["openai_compatible", "gemini", "groq", "secondary", "ollama"]
    result = []
    for raw in configured.lower().split(","):
        name = aliases.get(raw.strip(), raw.strip())
        if name not in {"openai_compatible", "gemini", "groq", "secondary", "ollama"}:
            raise AIConfigurationError("Unknown AI provider selection.")
        if name not in result:
            result.append(name)
    return result


def _adapter(name, operation):
    policy = POLICIES[operation]
    prefix = f"AI_{operation.upper()}_"
    override = env(prefix + name.upper() + "_MODEL")
    fast = policy.tier == "fast"
    if name == "ollama":
        if not enabled("OLLAMA_ENABLED"):
            return None
        legacy = env(policy.local_env) if policy.local_env else ""
        if legacy == "router":
            legacy = ""
        local = "llama3.2:1b" if policy.local_env == "INTERVIEW_OLLAMA_MODEL" else "llama3.2:3b"
        model = override or legacy or (env("OLLAMA_FAST_MODEL") if fast else "") or (
            env("OLLAMA_MODEL") if not policy.local_env else "") or local
        adapter = OllamaGenerationProvider(model=model)
        # Short prompts need less KV cache than long-form grading and coaching.
        if operation in {"questions", "roles", "follow_up", "project_defence"}:
            adapter.num_ctx = min(adapter.num_ctx, 4096)
        adapter.num_ctx = max(1024, setting(prefix + "OLLAMA_CONTEXT", adapter.num_ctx, 131072))
        adapter.provider_label = name
        adapter.keep_alive = "30m"
    else:
        if name in {"gemini", "groq"}:
            key = env(name.upper() + "_API_KEY")
            if not key:
                return None
            if name == "gemini":
                url = GEMINI_OPENAI_CHAT_URL
                default = DEFAULT_GEMINI_FAST_MODEL if fast else DEFAULT_GEMINI_REASONING_MODEL
            else:
                url = GROQ_OPENAI_CHAT_URL
                default = DEFAULT_GROQ_FAST_MODEL if fast else DEFAULT_GROQ_REASONING_MODEL
            group = name.upper()
        else:
            group = "LLM" if name == "openai_compatible" else "LLM_FALLBACK"
            url, key, default = env(group + "_API_URL"), env(group + "_API_KEY"), ""
            if not url:
                return None
        parsed = urlsplit(url)
        if not parsed.hostname or parsed.username or parsed.password or (
            parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost", "::1"})
        ):
            raise AIConfigurationError("Invalid provider endpoint.")
        model = override or (env(group + "_FAST_MODEL") if fast else "") or env(group + "_MODEL") or default
        if not model:
            return None
        adapter = OpenAICompatibleGenerationProvider(api_url=url, api_key=key, model=model, provider_label=name)
        adapter.json_mode = enabled(group + "_JSON_MODE")
    adapter.operation = operation
    adapter.max_tokens = setting(prefix + "MAX_TOKENS", policy.tokens, 8192)
    adapter.request_timeout = setting(prefix + "REQUEST_TIMEOUT", policy.seconds, 180)
    return adapter


def build_configured_providers(task="reasoning"):
    if task not in POLICIES:
        raise AIConfigurationError("Unknown AI operation.")
    providers = []
    for name in _order(task):
        try:
            candidate = _adapter(name, task)
        except (AIConfigurationError, ValueError):
            continue
        if candidate is not None:
            providers.append(candidate)
    return providers


def get_generation_provider(task="reasoning") -> LLMGenerationProvider:
    return FallbackChainGenerationProvider(build_configured_providers(task), task)


def describe_configured_providers():
    """Actual observations only. No prompts, model paths, keys, endpoints or account IDs."""
    result = {}
    for task, policy in POLICIES.items():
        try:
            providers = build_configured_providers(task)
        except AIConfigurationError:
            providers = []
        result[task] = dict(prompt=policy.version, tier=policy.tier,
                            providers=[availability(p) for p in providers])
    return result
