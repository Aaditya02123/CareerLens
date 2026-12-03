import re

from app.models.skills import SkillExtractionResult
from app.services.skill_normalizer import (
    CANONICAL_SKILLS,
    SKILL_NORMALIZATION_MAP,
    normalize_skills,
)

SKILL_VOCABULARY = CANONICAL_SKILLS

_ALIASES_BY_CANONICAL: dict[str, list[str]] = {}
for _raw_alias, _canonical in SKILL_NORMALIZATION_MAP.items():
    _ALIASES_BY_CANONICAL.setdefault(_canonical, []).append(_raw_alias)

_NEGATION_CUE_RE = re.compile(
    r"\b(?:"
    r"never\s+(?:used|worked\s+with|touched|learned|tried)"
    r"|no\s+(?:prior\s+)?experience\s+(?:with|in)"
    r"|(?:have\s+not|haven['’]?t|did\s+not|didn['’]?t)\s+used?"
    r"|not\s+(?:familiar|experienced)\s+with"
    r"|(?:do\s+not|don['’]?t)\s+(?:know|use)"
    r"|without\s+(?:any\s+)?(?:experience\s+with|using)"
    r"|lack(?:s|ing)?\s+(?:experience\s+(?:with|in)|knowledge\s+of)"
    r")\b",
    re.IGNORECASE,
)


def _compile_skill_patterns(terms: list[str]) -> list[re.Pattern[str]]:
    patterns: list[re.Pattern[str]] = []
    for term in sorted(set(terms), key=len, reverse=True):
        escaped = re.escape(term)
        patterns.append(
            re.compile(
                rf"(?<![A-Za-z0-9+#]){escaped}(?![A-Za-z0-9+#])",
                re.IGNORECASE,
            )
        )
    return patterns


SKILL_PATTERNS: dict[str, list[re.Pattern[str]]] = {
    skill: _compile_skill_patterns([skill, *_ALIASES_BY_CANONICAL.get(skill, [])])
    for skill in SKILL_VOCABULARY
}


def _normalize_text(text: str) -> str:
    """Normalize whitespace so skills can span extracted text line breaks."""
    return re.sub(r"\s+", " ", text or "").strip()


def _is_negated_match(text: str, match_start: int) -> bool:
    """Inspect only the immediate clause before match_start for explicit negation."""
    window_start = max(0, match_start - 90)
    preceding = text[window_start:match_start]
    # Split on punctuation / contrast conjunctions so prior sentences don't taint positive clauses
    clause = re.split(r"[.!?\n;,]|\b(?:but|however|though|although|instead)\b", preceding, flags=re.IGNORECASE)[-1]
    return bool(_NEGATION_CUE_RE.search(clause))


def extract_skills(text: str) -> SkillExtractionResult:
    """Extract and normalize non-negated canonical skills from resume text."""
    normalized_text = _normalize_text(text)
    if not normalized_text:
        return SkillExtractionResult(skills=[])

    detected_skills: list[str] = []
    for skill in SKILL_VOCABULARY:
        matched_positively = False
        for pattern in SKILL_PATTERNS[skill]:
            for match in pattern.finditer(normalized_text):
                if not _is_negated_match(normalized_text, match.start()):
                    matched_positively = True
                    break
            if matched_positively:
                break
        if matched_positively:
            detected_skills.append(skill)

    return SkillExtractionResult(
        skills=normalize_skills(detected_skills)
    )
