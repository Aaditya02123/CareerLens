"""Compatibility interface for the original interview evaluation endpoint."""
import json
import os

from app.services.llm.base import LLMEvaluationPayload
from app.services.llm.errors import AIConfigurationError as LLMConfigurationError, AIProviderError as LLMProviderError
from app.services.llm.router_generator import OpenAICompatibleGenerationProvider, get_generation_provider
from app.services.llm.routing import FallbackChainGenerationProvider


class RoutedInterviewProvider:
    def __init__(self, generation=None):
        self.generation = generation

    def evaluate(self, prompt, context):
        provider = self.generation or get_generation_provider("legacy_evaluation")
        schema = LLMEvaluationPayload.model_json_schema()
        schema.update(required=list(schema["properties"]), additionalProperties=False)
        raw = provider.generate_structured(
            system_prompt="Grade only the supplied response using the given scoring rules and evidence.",
            prompt=prompt, response_schema=schema,
        )
        return LLMEvaluationPayload.model_validate(json.loads(raw))


class OpenAICompatibleInterviewProvider(RoutedInterviewProvider):
    """Retain explicit adapter injection for existing callers and integration tests."""
    def __init__(self, api_key=None, api_url=None, model=None, timeout_seconds=30.0):
        self.api_key = api_key or os.getenv("LLM_API_KEY", "")
        self.api_url = api_url or os.getenv("LLM_API_URL") or "https://api.openai.com/v1/chat/completions"
        self.model = model or os.getenv("LLM_MODEL") or "gpt-4o-mini"
        self.timeout_seconds = timeout_seconds

    def evaluate(self, prompt, context):
        if not self.api_key:
            raise LLMConfigurationError("The API key is not configured.")
        adapter = OpenAICompatibleGenerationProvider(
            api_key=self.api_key, api_url=self.api_url, model=self.model)
        adapter.request_timeout = self.timeout_seconds
        self.generation = FallbackChainGenerationProvider([adapter], "legacy_evaluation")
        return super().evaluate(prompt, context)
