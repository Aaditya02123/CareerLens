from __future__ import annotations

import json

from app.models.match_explaination import MatchExplanationResponse
from app.services.llm.generator import LLMGenerationProvider


class JobExplanationGenerator:
    """Generate only the grounded WHY IT FITS text."""

    def __init__(self, provider: LLMGenerationProvider) -> None:
        self.provider = provider

    def generate(
        self,
        *,
        explanation: MatchExplanationResponse,
        job_title: str,
        company: str | None,
        job_description: str = "",
    ) -> str:
        from app.services.job_explanation_service import (
            JOB_EXPLANATION_SYSTEM_PROMPT,
            build_job_explanation_prompt,
        )

        prompt = build_job_explanation_prompt(
            job_title=job_title,
            company=company,
            job_description=job_description,
            match_level=explanation.match_level,
            hybrid_score=explanation.hybrid_score,
            required_skill_score=explanation.required_skill_score,
            preferred_skill_score=explanation.preferred_skill_score,
            semantic_score=explanation.semantic_score,
            matched_required_skills=explanation.matched_required_skills,
            missing_required_skills=explanation.missing_required_skills,
            matched_preferred_skills=explanation.matched_preferred_skills,
            evidence=explanation.evidence,
        )

        if callable(getattr(self.provider, "generate_structured", None)):
            matched = list(dict.fromkeys(explanation.matched_required_skills + explanation.matched_preferred_skills))
            if not matched:
                raise ValueError("No verified match to explain.")
            schema = {
                "type": "object", "required": ["skill", "insight"], "additionalProperties": False,
                "properties": {"skill": {"type": "string", "enum": matched},
                               "insight": {"type": "string", "minLength": 15, "maxLength": 480}},
            }
            raw = self.provider.generate_structured(
                system_prompt=JOB_EXPLANATION_SYSTEM_PROMPT +
                    " Return JSON with one matched skill and the plain text insight naming that exact skill.",
                prompt=prompt, response_schema=schema,
            )
            parsed = json.loads(raw)
            if parsed["skill"] not in matched or parsed["skill"].casefold() not in parsed["insight"].casefold():
                raise ValueError("The explanation did not cite a matched skill.")
            return parsed["insight"].strip()

        result = self.provider.generate(
            system_prompt=JOB_EXPLANATION_SYSTEM_PROMPT,
            prompt=prompt,
        )

        return result.strip()