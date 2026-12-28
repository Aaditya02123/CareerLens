from __future__ import annotations

import json
import logging
from app.services.usage import Limited
from app.services.llm.observability import generation_context, new_correlation_id

from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.models.job_explanation import JobExplanationResult
from app.models.match_explaination import MatchEvidence, MatchExplanationResponse
from app.repositories.job_repository import JobRepository
from app.services.hybrid_matching_service import JobNotFoundError
from app.services.job_explanation_generator import JobExplanationGenerator
from app.services.llm.generator import LLMGenerationProvider
from app.services.llm.router_generator import get_generation_provider
from app.services.match_explaination_service import explain_match

_LOGGER = logging.getLogger(__name__)


JOB_EXPLANATION_SYSTEM_PROMPT = """
You are CareerLens, a career intelligence assistant.

Generate only the candidate-facing WHY IT FITS content for an already-computed
job match. The deterministic CareerLens matching system is authoritative.

Never invent skills, resume evidence, qualifications, or experience.
Use only supplied resume evidence when discussing the candidate.
Never use the job title, company, location, or other job metadata as evidence.
Never use job metadata as evidence that the candidate possesses a skill.
Preserve supplied evidence source_type, source_title, excerpt, and strength.
Never describe supporting evidence as direct evidence.
Never reinterpret scores 
Never change matched/missing skill status.
Do not make hiring, employability, success, or selection predictions.
Do not recommend external courses, websites, certifications, products,
companies, or learning platforms unless explicitly supplied.
Do not expose internal field names.
Return only the WHY IT FITS content, without a heading.
Keep it to one or two concise sentences.
Plain text only. Do not use Markdown.
Do not include any additional sections.
""".strip()


def build_job_explanation_prompt(
    *,
    job_title: str,
    company: str | None,
    match_level: str,
    hybrid_score: float,
    required_skill_score: float,
    preferred_skill_score: float,
    semantic_score: float,
    matched_required_skills: list[str],
    missing_required_skills: list[str],
    matched_preferred_skills: list[str],
    evidence: list[MatchEvidence],
    job_description: str = "",
) -> str:
    evidence_payload = [
        {
            "skill": item.skill,
            "source_type": item.source_type,
            "source_title": item.source_title,
            "excerpt": item.excerpt,
            "strength": item.strength,
        }
        for item in sorted(evidence, key=lambda e: e.source_type not in ("experience", "project"))[:6]
    ]

    context = {
        "role": {
            "title": job_title,
            "company": company,
            "requirements": job_description[:1800],
        },
        "matched_skills": {
            "required": matched_required_skills,
            "preferred": matched_preferred_skills,
        },
        "unmatched_requirements": missing_required_skills,
        "resume_evidence": evidence_payload,
    }

    return f"""
Write only the WHY IT FITS content for this candidate-to-job match.

Return one or two concise plain-text sentences explaining why the match
fits. Do not output the "WHY IT FITS" heading itself.

Use only the supplied matched skills and resume evidence. The role metadata
describes the target role but is never evidence that the candidate possesses
a skill. Preserve the evidence source and strength accurately. Do not invent
facts, qualifications, scores, or external recommendations. Do not add
a heading, Markdown, or any additional sections.

Context:
{json.dumps(context, ensure_ascii=False, indent=2)}
""".strip()


def build_deterministic_gap(
    missing_required_skills: list[str],
) -> str:
    skills = [
        skill.strip()
        for skill in missing_required_skills
        if skill and skill.strip()
    ]

    if not skills:
        return "No required skill gaps were detected."

    if len(skills) == 1:
        return (
            f"{skills[0]} is a required skill that is currently "
            "missing from the resume analysis."
        )

    if len(skills) == 2:
        joined = f"{skills[0]} and {skills[1]}"
    else:
        joined = f"{', '.join(skills[:-1])}, and {skills[-1]}"

    return (
        "The required skills currently missing from the resume "
        f"analysis are {joined}."
    )


def build_deterministic_next_step(
    missing_required_skills: list[str],
    matched_required_skills: list[str],
    evidence: list[MatchEvidence],
) -> str:
    missing = [
        skill.strip()
        for skill in missing_required_skills
        if skill and skill.strip()
    ]

    if missing:
        if len(missing) == 1:
            return (
                f"Prioritize developing {missing[0]} because it is "
                "the remaining required-skill gap."
            )

        if len(missing) == 2:
            joined = f"{missing[0]} and {missing[1]}"
        else:
            joined = f"{', '.join(missing[:-1])}, and {missing[-1]}"

        return (
            f"Prioritize developing {joined} because they are the "
            "remaining required-skill gaps."
        )

    source_types = {
        item.source_type.strip().lower()
        for item in evidence
        if item.source_type and item.source_type.strip()
    }

    if {"project", "experience"} & source_types:
        return (
            "Focus on demonstrating your existing resume evidence through "
            "concrete project outcomes and implementation details."
        )

    if {"education", "certification", "skill"} & source_types:
        return (
            "Focus on communicating the existing resume evidence clearly "
            "through concrete examples."
        )

    return (
        "Focus on communicating the existing resume alignment clearly "
        "through concrete examples from your resume."
    )


def _is_section_heading(line: str, heading: str) -> bool:
    normalized = line.strip().upper()

    return normalized in {
        heading,
        f"**{heading}**",
        f"## {heading}",
    }


def _sanitize_why_it_fits(value: str) -> str:
    lines = [
        line.strip()
        for line in value.replace("\r\n", "\n").split("\n")
        if line.strip()
    ]

    if not lines:
        return (
            "The supplied resume evidence supports the deterministic "
            "match."
        )

    why_start = next(
        (
            index
            for index, line in enumerate(lines)
            if _is_section_heading(line, "WHY IT FITS")
        ),
        None,
    )

    if why_start is not None:
        lines = lines[why_start + 1 :]

    for index, line in enumerate(lines):
        if _is_section_heading(line, "GAP") or _is_section_heading(
            line,
            "NEXT STEP",
        ):
            lines = lines[:index]
            break

    cleaned = " ".join(lines)
    cleaned = cleaned.replace("```", "").strip()

    return cleaned or (
        "The supplied resume evidence supports the deterministic match."
    )


def build_deterministic_why_it_fits(
    explanation: MatchExplanationResponse,
    job_title: str,
    company: str | None = None,
) -> str:
    """Generate grounded candidate-facing WHY IT FITS text deterministically.

    Acts as an authoritative fallback when the LLM service is offline or unreachable,
    strictly adhering to verified matched skills and resume evidence.
    """
    target = f"{job_title} role at {company}" if company else f"{job_title} role"
    matched_req = [
        skill.strip()
        for skill in explanation.matched_required_skills
        if skill and skill.strip()
    ]
    matched_pref = [
        skill.strip()
        for skill in explanation.matched_preferred_skills
        if skill and skill.strip()
    ]

    if matched_req:
        if len(matched_req) == 1:
            skills_str = matched_req[0]
        elif len(matched_req) == 2:
            skills_str = f"{matched_req[0]} and {matched_req[1]}"
        else:
            skills_str = f"{', '.join(matched_req[:2])}, and {matched_req[2]}"

        sentence1 = (
            f"Your resume demonstrates verified background in {skills_str}, "
            f"directly aligning with the core requirements for the {target}."
        )
    elif matched_pref:
        if len(matched_pref) == 1:
            skills_str = matched_pref[0]
        else:
            skills_str = f"{matched_pref[0]} and {matched_pref[1]}"

        sentence1 = (
            f"Your profile reflects relevant experience in {skills_str}, "
            f"matching preferred qualifications for the {target}."
        )
    else:
        sentence1 = (
            f"Your background provides foundational qualifications relevant to the {target}."
        )

    source_types = {
        item.source_type.strip().lower()
        for item in explanation.evidence
        if item.source_type and item.source_type.strip()
    }
    if {"project", "experience"} & source_types:
        sentence2 = " Your hands-on project and experience history reinforce this alignment."
    elif {"education", "certification"} & source_types:
        sentence2 = " Your verified education and certification history reinforce this match."
    else:
        sentence2 = ""

    return f"{sentence1}{sentence2}".strip()


def compose_job_explanation(
    *,
    why_it_fits: str,
    gap: str,
    next_step: str,
) -> str:
    return (
        f"WHY IT FITS\n{why_it_fits}\n\n"
        f"GAP\n{gap}\n\n"
        f"NEXT STEP\n{next_step}"
    )


def generate_job_explanation(
    *,
    resume_id: int,
    job_id: int,
    session: Session,
    provider: LLMGenerationProvider | None = None,
) -> JobExplanationResult:
    deterministic = explain_match(
        resume_id=resume_id,
        job_id=job_id,
        session=session,
    )

    job = JobRepository(session).get_by_id(job_id)

    if job is None:
        raise JobNotFoundError(
            "The requested job was not found."
        )

    origin = "ai"
    try:
        if provider is None:
            provider = get_generation_provider("job_fit")
        with generation_context(operation="job_fit", correlation_id=new_correlation_id(),
                                attempt=1, provider=provider):
            raw_why_it_fits = JobExplanationGenerator(provider=provider).generate(
                explanation=deterministic, job_title=job.title, company=job.company,
                job_description=getattr(job, "description", "") or "",
            )
        if not raw_why_it_fits.strip():
            raise ValueError("Empty job fit summary")
        why_it_fits = _sanitize_why_it_fits(raw_why_it_fits)
    except Limited:
        raise
    except Exception as error:
        origin = "evidence"
        _LOGGER.warning(
            "LLM generation failed or provider unavailable for job explanation "
            "(resume_id=%s, job_id=%s): %s. Falling back to deterministic explanation.",
            resume_id,
            job_id,
            type(error).__name__,
        )
        why_it_fits = build_deterministic_why_it_fits(
            explanation=deterministic,
            job_title=job.title,
            company=job.company,
        )

    gap = build_deterministic_gap(
        deterministic.missing_required_skills
    )

    next_step = build_deterministic_next_step(
        deterministic.missing_required_skills,
        deterministic.matched_required_skills,
        deterministic.evidence,
    )

    return JobExplanationResult(
        origin=origin,
        resume_id=deterministic.resume_id,
        job_id=deterministic.job_id,
        hybrid_score=deterministic.hybrid_score,
        why_it_fits=why_it_fits,
        gap=gap,
        next_step=next_step,
        explanation=compose_job_explanation(
            why_it_fits=why_it_fits,
            gap=gap,
            next_step=next_step,
        ),
    )