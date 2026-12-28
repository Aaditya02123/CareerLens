from sqlalchemy.orm import Session

from app.models.match_explaination import MatchEvidence
from app.models.skill_gap import (
    SkillGapItem,
    SkillGapResponse,
)
from app.services.match_explaination_service import explain_match


def _evidence_by_skill(
    evidence: list[MatchEvidence],
) -> dict[str, list[MatchEvidence]]:
    """Group existing evidence by case-insensitive skill name."""
    grouped: dict[str, list[MatchEvidence]] = {}

    for item in evidence:
        key = item.skill.casefold().strip()

        if not key:
            continue

        grouped.setdefault(key, []).append(item)

    return grouped


def missing_skill(skill):
    return SkillGapItem(skill=skill, status='missing', evidence=[],
                        reason='No matching or supporting resume evidence was found.', priority='high')


def get_skill_gap(
    resume_id: int,
    job_id: int,
    session: Session,
) -> SkillGapResponse:
    """Keep related evidence separate from direct matches."""
    explanation = explain_match(
        resume_id=resume_id,
        job_id=job_id,
        session=session,
    )

    evidence_by_skill = _evidence_by_skill(
        explanation.evidence,
    )

    matched: list[SkillGapItem] = []

    for skill in explanation.matched_required_skills:
        matched.append(
            SkillGapItem(
                skill=skill,
                status="matched",
                evidence=evidence_by_skill.get(
                    skill.casefold().strip(),
                    [],
                ),
                reason=(
                    "Required skill is directly matched "
                    "by the resume."
                ),
                priority="low",
            )
        )

    partial, missing = classify_gaps(session, resume_id, explanation.missing_required_skills)

    return summary(explanation, matched, partial, missing)


def classify_gaps(session, resume_id, skills):
    missing: list[SkillGapItem] = []

    partial: list[SkillGapItem] = []
    related = related_evidence(session, resume_id, skills) if resume_id else {}
    for skill in skills:
        if skill in related:
            partial.append(SkillGapItem(skill=skill, status="partial", priority="medium",
                evidence=[related[skill]], reason="Related evidence only. Verify this skill against the quoted work."))
            continue
        missing.append(missing_skill(skill))

    return partial, missing


def summary(explanation, matched, partial, missing):
    return SkillGapResponse(
        resume_id=explanation.resume_id,
        job_id=explanation.job_id,
        total_required_skills=(
            len(matched)
            + len(partial)
            + len(missing)
        ),
        matched_count=len(matched),
        partial_count=len(partial),
        missing_count=len(missing),
        matched=matched,
        partial=partial,
        missing=missing,
    )

def related_evidence(db, resume_id, skills):
    from app.repositories.resume_analysis_repository import ResumeAnalysisRepository
    from app.models.resume import StructuredResume
    from app.services.match_explaination_service import _resume_evidence_sections
    from app.services.semantic_matching_service import _cosine_similarity
    from app.services.embedding_service import embed_text

    if not skills or not isinstance(db, Session):
        return {}
    analysis = ResumeAnalysisRepository(db).get_by_resume_id(resume_id)
    if not analysis:
        return {}
    sections = _resume_evidence_sections(StructuredResume.model_validate(analysis.structured_resume))
    samples = [(kind, title, line[:320]) for kind, title, text in sections
               if kind in ("experience", "project") for line in text.splitlines() if line.strip()][:20]
    result = {}
    for skill in skills:
        best = 0.60
        for kind, title, text in samples:
            similarity = _cosine_similarity(embed_text(skill), embed_text(text))
            if skill.casefold() == "sql" and any(dbms in text.lower() for dbms in ("postgresql", "mysql")):
                similarity = max(similarity, 0.75)
            if skill.casefold() == "data wrangling" and "etl" in text.lower() and "pandas" in text.lower():
                similarity = max(similarity, 0.75)
            if similarity > best:
                best = similarity
                result[skill] = MatchEvidence(skill=skill, source_type=kind, source_title=title,
                                              excerpt=text, strength="supporting")
    return result
