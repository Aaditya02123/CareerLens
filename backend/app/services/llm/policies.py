"""Versioned defaults shared by transport, workflow deadlines and health reporting."""
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Policy:
    tier: str
    seconds: int
    tokens: int
    version: str
    local_env: str = ""


POLICIES = {
    "fast": Policy("fast", 20, 640, "fast.v1"),
    "reasoning": Policy("reasoning", 60, 2048, "reasoning.v1"),
    "roles": Policy("fast", 18, 400, "roles.v1", "JOB_DISCOVERY_MODEL"),
    "job_fit": Policy("fast", 15, 320, "job-fit.v2", "JOB_FIT_MODEL"),
    "skill_proof": Policy("fast", 20, 800, "skill-proof.v1", "JOB_FIT_MODEL"),
    "roadmap": Policy("reasoning", 45, 1800, "roadmap.v2", "JOB_DISCOVERY_MODEL"),
    "questions": Policy("fast", 90, 960, "questions.v2", "INTERVIEW_OLLAMA_MODEL"),
    "project_defence": Policy("reasoning", 60, 960, "defence.v2", "INTERVIEW_ASSESSMENT_MODEL"),
    "follow_up": Policy("fast", 25, 640, "follow-up.v1", "INTERVIEW_OLLAMA_MODEL"),
    "evaluation": Policy("reasoning", 75, 1800, "rubric.v2", "INTERVIEW_ASSESSMENT_MODEL"),
    "exemplar": Policy("reasoning", 45, 1200, "exemplar.v2", "INTERVIEW_ASSESSMENT_MODEL"),
    "legacy_evaluation": Policy("reasoning", 45, 1200, "legacy-evaluation.v2", "INTERVIEW_ASSESSMENT_MODEL"),
}


def setting(name, default, maximum):
    try:
        return max(1, min(int(os.getenv(name, str(default))), maximum))
    except ValueError:
        return default
