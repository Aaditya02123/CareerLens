CANONICAL_SKILLS = (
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
    "PostgreSQL",
    "MySQL",
    "MongoDB",
    "Redis",
    "FAISS",
    "Docker",
    "Kubernetes",
    "CI/CD",
    "GitHub Actions",
    "Linux",
    "AWS",
    "Azure",
    "Google Cloud",
    "Machine Learning",
    "Deep Learning",
    "Natural Language Processing",
    "Computer Vision",
    "TensorFlow",
    "PyTorch",
    "LangChain",
    "LLM",
    "RAG",
    "Pytest",
    "Playwright",
    "Vitest",
    "Git",
    "GitHub",
)


SKILL_NORMALIZATION_MAP = {
    skill.lower(): skill
    for skill in CANONICAL_SKILLS
}

SKILL_NORMALIZATION_MAP.update(
    {
        "postgres": "PostgreSQL",
        "postgresql": "PostgreSQL",
        "pgvector": "PostgreSQL",
        "reactjs": "React",
        "react.js": "React",
        "nextjs": "Next.js",
        "next.js": "Next.js",
        "tailwind": "Tailwind CSS",
        "tailwindcss": "Tailwind CSS",
        "nodejs": "Node.js",
        "node.js": "Node.js",
        "expressjs": "Express.js",
        "golang": "Go",
        "rest": "REST API",
        "restful api": "REST API",
        "restful apis": "REST API",
        "rest apis": "REST API",
        "ci/cd": "CI/CD",
        "cicd": "CI/CD",
        "ml": "Machine Learning",
        "machine learning": "Machine Learning",
        "dl": "Deep Learning",
        "deep learning": "Deep Learning",
        "nlp": "Natural Language Processing",
        "natural language processing": "Natural Language Processing",
        "llms": "LLM",
        "large language model": "LLM",
        "large language models": "LLM",
        "retrieval augmented generation": "RAG",
        "retrieval-augmented generation": "RAG",
        "oop": "Object-Oriented Programming",
        "object oriented programming": "Object-Oriented Programming",
        "object-oriented programming": "Object-Oriented Programming",
    }
)


def normalize_skills(skills: list[str]) -> list[str]:
    """Normalize known skills and remove duplicates in first-seen order."""
    normalized_skills = []
    seen_skills = set()

    for skill in skills:
        cleaned_skill = skill.strip()
        lookup_key = cleaned_skill.lower()
        canonical_skill = SKILL_NORMALIZATION_MAP.get(lookup_key, cleaned_skill)
        deduplication_key = canonical_skill.strip().lower()

        if deduplication_key in seen_skills:
            continue

        seen_skills.add(deduplication_key)
        normalized_skills.append(canonical_skill)

    return normalized_skills
