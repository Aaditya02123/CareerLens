from types import SimpleNamespace


def practice_role(title: str):
    """Only a candidate-specified focus. Do not invent employer criteria."""
    return SimpleNamespace(title=title, description="Resume practice for " + title,
                           required_skills=[], preferred_skills=[], responsibilities=[])
