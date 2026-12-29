"""Bound interview context to one project and its saved repository snapshot."""
from app.services.github_repo_service import extract_github_repos_from_text, redact_secrets


def project_claims(resume, repo_name):
    for project in resume.project_entries:
        links = extract_github_repos_from_text(f"{project.url or ''} {project.raw_text}")
        if any(link.casefold() == repo_name.casefold() for link in links):
            return redact_secrets(project.raw_text or " ".join(project.description))[:600]
    return ""


def project_evidence(question, blueprint=None):
    """Use the original question for follow-ups. Never mix unrelated repositories."""
    follow_reference = getattr(question,"code_context",None) if getattr(question,"is_follow_up",False) else None
    if getattr(question, "is_follow_up", False):
        question = getattr(question, "parent_question", None) or question
    source = getattr(question, "blueprint_question", None) or question
    if blueprint is None:
        blueprint = getattr(source, "blueprint", None)
    snapshot = getattr(blueprint, "github_context", None) or {}
    claim = getattr(source, "supporting_resume_evidence", None) or ""
    code = getattr(source, "code_context", None) or {}
    if follow_reference and follow_reference.get("repo")==code.get("repo") and follow_reference.get("commit_sha")==code.get("commit_sha"):
        code=follow_reference
    if code.get("structural"):
        context_note = "Static outline only. No implementation bodies. Do not infer missing behavior or authorship."
    if not code and getattr(source, "category", "project_based") != "project_based":
        return {"topics": getattr(source, "expected_answer_topics", None) or []}
    links = extract_github_repos_from_text(claim)
    repo = code.get("repo") or (links[0] if len(links) == 1 else claim)
    context = {"evidence_limit":context_note} if code.get("structural") else {}
    if claim and claim != code.get("repo"):
        context["resume_claim"] = redact_secrets(claim)[:600]
    for dossier in snapshot.get("dossiers", []):
        name = dossier.get("repo_full_name", "")
        if not name or name.casefold() != repo.casefold():
            continue
        context["repository"] = name
        context["commit"] = dossier.get("commit_sha", "")[:12]
        context["detected_frameworks"] = dossier.get("detected_frameworks", [])[:10]
        linked_claim = snapshot.get("project_claims", {}).get(name)
        if linked_claim:
            context["resume_claim"] = linked_claim
        snippets = dossier.get("code_snippets", [])
        break
    else:
        snippets = []
    excerpts = {}
    for snippet in [code, *snippets]:
        path = snippet.get("file_path")
        text = snippet.get("code", "").strip()
        if not path or not text or (snippet.get("repo") or repo).casefold() != repo.casefold():
            continue
        key = f"{path}:{snippet.get('start_line', 1)}"
        excerpts.setdefault(key, redact_secrets(text)[:1000 if snippet is code else 320])
        if len(excerpts) == 4:
            break
    if excerpts:
        context["code_excerpts"] = excerpts
    topics = list(getattr(source, "expected_answer_topics", None) or [])
    if code.get("language"):
        topics.insert(0, code["language"])
    if topics:
        context["topics"] = topics[:6]
    return context
