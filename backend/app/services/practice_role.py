import re
from app.repositories.campus import assigned_spec
from app.repositories.auth_repository import current_time
from types import SimpleNamespace


def drive_roles(spec, key):
    return [(role + " - " + spec["company"])[:155] + f" [Drive {key}]" for role in spec["roles"]]


def practice_role(title: str, db=None, user_id=None):
    """Only a candidate-specified focus. Do not invent employer criteria."""
    match = re.search(r" \[Drive (\d{1,9})\]$", title)
    if match and db is not None:
        key = int(match[1])
        spec = assigned_spec(db, user_id, key)
        if spec and spec["deadline"] > current_time() and title in drive_roles(spec, key):
            return SimpleNamespace(title=title, required_skills=spec["skills"], preferred_skills=[],
                                   responsibilities=[], description="Practice topics: " + ", ".join(spec["topics"]))
    return SimpleNamespace(title=title, description="Resume practice for " + title,
                           required_skills=[], preferred_skills=[], responsibilities=[])
