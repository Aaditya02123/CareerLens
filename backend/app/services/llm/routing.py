"""Per-operation contracts and process-local availability signals. Never store prompt contents."""
import json
import logging
import time
from dataclasses import dataclass
from threading import Lock
from urllib.parse import urlsplit

from jsonschema import Draft202012Validator
from referencing import Registry

from app.services.usage import Limited, meter
from app.services.llm.errors import AIConfigurationError, AIProviderError, AIProviderUnavailableError, AITimeoutError
from app.services.llm.observability import remaining_generation_seconds
from app.services.llm.policies import POLICIES, setting
from app.services.llm.structured import generate_structured_text, parse_json_object
from app.services.privacy_service import ConsentDenied


@dataclass
class Health:
    failures: int = 0
    blocked_until: float = 0
    last_success: int | None = None
    last_failure: int | None = None
    last_ms: int | None = None


_health = {}
_lock = Lock()
_log = logging.getLogger("app.llm")


def label(provider):
    return getattr(provider, "provider_label", "ollama")


def key(provider):
    return (label(provider), getattr(provider, "model", ""),
            getattr(provider, "api_url", getattr(provider, "base_url", "")))


def availability(provider):
    with _lock:
        state = _health.get(key(provider), Health())
        remaining = max(0, state.blocked_until - time.monotonic())
        status = ("cooldown" if remaining else "degraded" if state.failures else
                  "ready" if state.last_success else "untested")
        return dict(provider=label(provider), status=status, last_success=state.last_success,
                    last_failure=state.last_failure, latency_ms=state.last_ms,
                    retry_after=int(remaining + 0.99))


def record(provider, start, success):
    with _lock:
        state = _health.setdefault(key(provider), Health())
        state.last_ms = round(1000 * (time.monotonic() - start))
        if success:
            state.last_success = int(time.time())
            state.failures = 0
            state.blocked_until = 0
        else:
            state.last_failure = int(time.time())
            state.failures += 1
            if state.failures >= 3:
                state.blocked_until = time.monotonic() + 30


def validated(raw, schema):
    if schema is None:
        if not isinstance(raw, str) or not raw.strip() or len(raw) > 32000:
            raise ValueError("Invalid text")
        return raw.strip()
    value = parse_json_object(raw)
    validator = Draft202012Validator(schema, registry=Registry())
    if not validator.is_valid(value):
        raise ValueError("Invalid structured response")
    return json.dumps(value, allow_nan=False, ensure_ascii=False)


class FallbackChainGenerationProvider:
    """A route is request-scoped. All its calls share one monotonic deadline."""
    def __init__(self, providers, operation="reasoning"):
        if not providers:
            raise AIConfigurationError("No enabled AI provider for this operation.")
        self.providers = providers
        self.operation = operation
        self.policy = POLICIES[operation]
        self.model = getattr(providers[0], "model", "unknown")
        self.used = []
        self.deadline = None
        self.budget = setting("AI_" + operation.upper() + "_TIMEOUT", self.policy.seconds, 180)
        self.attempts = setting("AI_MAX_ATTEMPTS", 3, 5)

    @property
    def local_only(self):
        return all(urlsplit(getattr(p, "base_url", "")).hostname in {"localhost", "127.0.0.1", "::1"}
                   for p in self.providers)

    @property
    def attribution(self):
        return ",".join(self.used)[:100] or "unavailable"

    def _run(self, system_prompt, prompt, schema=None):
        if self.deadline is None:
            self.deadline = time.monotonic() + self.budget
        system = f"CareerLens prompt {self.policy.version}. " + system_prompt
        attempted = 0
        denied = False
        retry = []
        candidates = list(self.providers)
        while candidates or retry:
            if attempted >= self.attempts:
                break
            repeating = not candidates
            provider = (retry if repeating else candidates).pop(0)
            if availability(provider)["status"] == "cooldown":
                continue
            start = time.monotonic()
            try:
                remaining = remaining_generation_seconds(self.deadline - start)
            except TimeoutError:
                break
            if remaining <= 0:
                break
            if repeating:
                time.sleep(min(0.15, remaining / 4))
                remaining -= time.monotonic() - start
                if remaining <= 0:
                    break
            # Leave time for a different provider when the primary stalls.
            provider.timeout_seconds = min(getattr(provider, "request_timeout", self.budget),
                                           remaining / (2 if candidates and attempted + 1 < self.attempts else 1))
            try:
                # UTF-8 size plus output cap is a conservative admission estimate.
                estimate = len((system + prompt + json.dumps(schema)).encode()) + 128 + (
                    getattr(provider, "max_tokens", None) or self.policy.tokens)
                with meter("tokens", estimate, operation=self.operation, provider=label(provider),
                           model=getattr(provider, "model", "unknown")[:200]) as counts:
                    provider.usage_counts = counts
                    if schema is None:
                        raw = provider.generate(system_prompt=system, prompt=prompt)
                    else:
                        raw = generate_structured_text(provider, system_prompt=system, prompt=prompt, response_schema=schema)
                    result = validated(raw, schema)
                    if time.monotonic() > self.deadline:
                        raise TimeoutError
            except Limited:
                raise
            except Exception as exc:
                if isinstance(exc, ConsentDenied) or isinstance(exc.__cause__, ConsentDenied):
                    denied = True
                    continue
                attempted += 1
                code = getattr(exc, "status_code", None)
                transient = isinstance(exc, (TimeoutError, AITimeoutError, AIProviderUnavailableError, ValueError))
                if not repeating and (transient or code in {408, 429, 500, 502, 503, 504}):
                    retry.append(provider)
                record(provider, start, False)
                _log.warning("AI operation=%s provider=%s attempt=%s failure=%s",
                             self.policy.version, label(provider), attempted, type(exc).__name__)
                continue
            record(provider, start, True)
            self.model = getattr(provider, "model", "unknown")
            name = label(provider) + ":" + self.model
            if name not in self.used:
                self.used.append(name)
            _log.info("AI operation=%s provider=%s success", self.policy.version, label(provider))
            return result
        if denied and not attempted:
            raise AIProviderUnavailableError("External AI requires permission in Files & privacy.")
        raise AIProviderUnavailableError("AI could not produce a validated response. Please retry.")

    def generate(self, system_prompt, prompt):
        return self._run(system_prompt, prompt)

    def generate_structured(self, *, system_prompt, prompt, response_schema):
        return self._run(system_prompt, prompt, response_schema)
