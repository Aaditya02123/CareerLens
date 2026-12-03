from app.models.skills import (
    CategorizedSkillResult,
    Skill,
    SkillCategory,
)


SKILL_CATEGORIES = {
    SkillCategory.PROGRAMMING_LANGUAGE: {
        "Python",
        "Java",
        "JavaScript",
        "TypeScript",
        "SQL",
        "C",
        "C++",
        "C#",
        "Go",
        "Rust",
    },
    SkillCategory.FRAMEWORK_LIBRARY: {
        "React",
        "Next.js",
        "Angular",
        "Vue.js",
        "Tailwind CSS",
        "FastAPI",
        "Django",
        "Flask",
        "SQLAlchemy",
        "Pydantic",
        "Node.js",
        "Express.js",
        "REST API",
        "GraphQL",
    },
    SkillCategory.DATABASE: {
        "PostgreSQL",
        "MySQL",
        "MongoDB",
        "Redis",
        "FAISS",
    },
    SkillCategory.CLOUD: {
        "AWS",
        "Azure",
        "Google Cloud",
    },
    SkillCategory.DEVOPS_INFRASTRUCTURE: {
        "Docker",
        "Kubernetes",
        "CI/CD",
        "GitHub Actions",
        "Linux",
    },
    SkillCategory.AI_ML: {
        "Machine Learning",
        "Deep Learning",
        "Natural Language Processing",
        "Computer Vision",
        "TensorFlow",
        "PyTorch",
        "LangChain",
        "LLM",
        "RAG",
    },
    SkillCategory.TOOLS: {
        "Git",
        "GitHub",
        "Pytest",
        "Playwright",
        "Vitest",
    },
    SkillCategory.CORE_CS: set(),
}


def _category_for_skill(skill_name: str) -> SkillCategory:
    """Return the category assigned to a canonical skill name."""
    for category, skills in SKILL_CATEGORIES.items():
        if skill_name in skills:
            return category

    return SkillCategory.OTHER


def categorize_skills(skills: list[str]) -> CategorizedSkillResult:
    """Assign one deterministic category to each skill in input order."""
    categorized_skills = [
        Skill(
            name=skill_name,
            category=_category_for_skill(skill_name),
        )
        for skill_name in skills
    ]

    return CategorizedSkillResult(skills=categorized_skills)
