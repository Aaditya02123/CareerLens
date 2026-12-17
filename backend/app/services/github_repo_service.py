from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import os
import re
from typing import Any, Callable
from urllib import error, parse, request

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.github_dossier import (
    GitHubAuthenticitySignals,
    GitHubCodeSnippet,
    GitHubRepoDossier,
    GitHubRepoDossierPayload,
    GitHubRepoSummary,
)
from app.models.resume import StructuredResume
from app.models.skills import CategorizedSkillResult

_LOGGER = logging.getLogger(__name__)

GITHUB_API_BASE = "https://api.github.com"

_GITHUB_REPO_RE = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)",
    re.IGNORECASE,
)
_OWNER_OR_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+$")

_IGNORED_DIR_SEGMENTS = {
    "node_modules",
    ".git",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    "coverage",
    ".pytest_cache",
    "vendor",
    "target",
}

_SENSITIVE_FILE_PATTERNS = (
    re.compile(r"(^|/)\.env($|\.)", re.IGNORECASE),
    re.compile(r"\.(pem|key|p12|pfx|crt|jks|keystore)$", re.IGNORECASE),
    re.compile(r"(^|/)id_(rsa|ed25519|ecdsa)(\.pub)?$", re.IGNORECASE),
    re.compile(r"(^|/)(secrets?|credentials?)\.(json|ya?ml|toml|ini|txt)$", re.IGNORECASE),
)

_BINARY_OR_LOCK_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
    ".ico",
    ".pdf",
    ".zip",
    ".tar",
    ".gz",
    ".woff",
    ".woff2",
    ".ttf",
    ".mp4",
    ".mp3",
    ".lock",
    ".pyc",
}

_LOCK_FILENAMES = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "uv.lock",
    "cargo.lock",
}

_SECRET_REDACTION_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bgsk_[A-Za-z0-9_-]{16,}\b"), "[REDACTED_API_KEY]"),
    (re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b"), "[REDACTED_GOOGLE_KEY]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"\bBearer\s+[A-Za-z0-9._-]{16,}\b", re.IGNORECASE), "Bearer [REDACTED_TOKEN]"),
    (
        re.compile(
            r"((?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis)://[^:\s/]+:)([^@\s]+)(@)",
            re.IGNORECASE,
        ),
        r"\1[REDACTED_PASSWORD]\3",
    ),
    (
        re.compile(
            r"""(?i)\b([A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|TOKEN|AUTH)[A-Z0-9_]*)\s*([:=])\s*(['"]?)(?!\[REDACTED_)([^\s'"\n;,]{6,})\3"""
        ),
        r"\1\2\3[REDACTED_SECRET]\3",
    ),
)

_PROMPT_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(?:all\s+|previous\s+|above\s+)?instructions?", re.IGNORECASE),
    re.compile(r"disregard\s+(?:all\s+|previous\s+)?(?:rules|rubric|instructions?)", re.IGNORECASE),
    re.compile(r"(?:give|score|rate)\s+(?:this\s+|me\s+|candidate\s+)?(?:100|5/5|full\s+marks)", re.IGNORECASE),
    re.compile(r"</?untrusted_repo_data[^>]*>", re.IGNORECASE),
)

_LANGUAGE_BY_EXT = {
    ".py": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "typescript",
    ".go": "go",
    ".java": "java",
    ".rs": "rust",
    ".cs": "csharp",
    ".rb": "ruby",
    ".php": "php",
    ".sql": "sql",
}

_FRAMEWORK_MARKERS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("FastAPI", re.compile(r"\bfastapi\b", re.IGNORECASE)),
    ("Django", re.compile(r"\bdjango\b", re.IGNORECASE)),
    ("Flask", re.compile(r"\bflask\b", re.IGNORECASE)),
    ("React", re.compile(r"\breact\b", re.IGNORECASE)),
    ("Next.js", re.compile(r"\bnext\b|next\.config", re.IGNORECASE)),
    ("TypeScript", re.compile(r"\btypescript\b|\.tsx?$", re.IGNORECASE)),
    ("Tailwind CSS", re.compile(r"tailwind", re.IGNORECASE)),
    ("SQLAlchemy", re.compile(r"\bsqlalchemy\b", re.IGNORECASE)),
    ("PostgreSQL", re.compile(r"\bpsycopg|postgres|pgvector", re.IGNORECASE)),
    ("MongoDB", re.compile(r"\bpymongo|motor|mongoose|mongodb\b", re.IGNORECASE)),
    ("Redis", re.compile(r"\bredis\b|aioredis", re.IGNORECASE)),
    ("Playwright", re.compile(r"\bplaywright\b", re.IGNORECASE)),
    ("Docker", re.compile(r"dockerfile|docker-compose", re.IGNORECASE)),
    ("Pytest", re.compile(r"\bpytest\b", re.IGNORECASE)),
    ("Vitest", re.compile(r"\bvitest\b", re.IGNORECASE)),
    ("Express", re.compile(r"\bexpress\b", re.IGNORECASE)),
    ("Node.js", re.compile(r"package\.json", re.IGNORECASE)),
    ("Pydantic", re.compile(r"\bpydantic\b", re.IGNORECASE)),
)


class GitHubRepoError(RuntimeError):
    """Raised when a GitHub repository cannot be validated or inspected."""


def redact_secrets(text: str) -> str:
    """Redact credentials, tokens, and connection passwords before storage or LLM use."""
    if not text:
        return ""
    cleaned = text
    for pattern, replacement in _SECRET_REDACTION_PATTERNS:
        cleaned = pattern.sub(replacement, cleaned)
    return cleaned


def isolate_untrusted_text(text: str, *, source: str) -> str:
    """Neutralize prompt-injection phrases and wrap repo content as untrusted data."""
    redacted = redact_secrets(text or "")
    for pattern in _PROMPT_INJECTION_PATTERNS:
        redacted = pattern.sub("[FILTERED_UNTRUSTED_DIRECTIVE]", redacted)
    safe_source = re.sub(r"[^A-Za-z0-9_./:-]", "_", source)
    return (
        f'<untrusted_repo_data source="{safe_source}">\n'
        f"{redacted.strip()}\n"
        "</untrusted_repo_data>"
    )


def parse_github_repo_identifier(raw: str) -> tuple[str, str]:
    """Validate and extract (owner, repo) strictly from a GitHub URL or owner/repo."""
    candidate = (raw or "").strip()
    if not candidate:
        raise GitHubRepoError("GitHub repository URL must not be empty.")

    match = _GITHUB_REPO_RE.search(candidate)
    if match:
        owner, repo = match.group(1), match.group(2)
    elif "/" in candidate and "://" not in candidate and " " not in candidate:
        parts = [p for p in candidate.strip("/").split("/") if p]
        if len(parts) < 2:
            raise GitHubRepoError(f"Invalid GitHub repository reference: {raw}")
        owner, repo = parts[0], parts[1]
    else:
        raise GitHubRepoError(
            "Only valid github.com repository URLs or 'owner/repo' identifiers are supported."
        )

    repo = repo.removesuffix(".git").rstrip(".,;:)")
    if not _OWNER_OR_REPO_RE.match(owner) or not _OWNER_OR_REPO_RE.match(repo):
        raise GitHubRepoError("GitHub owner or repository name contains unsupported characters.")
    if owner in {"settings", "topics", "explore", "orgs", "features"}:
        raise GitHubRepoError(f"Not a valid GitHub repository URL: {raw}")
    return owner, repo


def extract_github_repos_from_text(text: str) -> list[str]:
    """Extract normalized unique owner/repo identifiers from resume text."""
    seen: list[str] = []
    for match in _GITHUB_REPO_RE.finditer(text or ""):
        owner = match.group(1)
        repo = match.group(2).removesuffix(".git").rstrip(".,;:)")
        if (
            _OWNER_OR_REPO_RE.match(owner)
            and _OWNER_OR_REPO_RE.match(repo)
            and owner.lower() not in {"settings", "topics", "explore", "orgs", "features"}
        ):
            full = f"{owner}/{repo}"
            if full.lower() not in {item.lower() for item in seen}:
                seen.append(full)
    return seen


def is_sensitive_or_ignored_path(path: str) -> bool:
    """Return True for secrets, binaries, lockfiles, and vendor directories."""
    parts = [part.lower() for part in path.split("/") if part]
    if any(part in _IGNORED_DIR_SEGMENTS for part in parts[:-1]):
        return True
    filename = parts[-1] if parts else ""
    if filename in _LOCK_FILENAMES:
        return True
    if any(pattern.search(path) for pattern in _SENSITIVE_FILE_PATTERNS):
        return True
    _, ext = os.path.splitext(filename)
    if ext in _BINARY_OR_LOCK_EXTENSIONS:
        return True
    return False


def _default_github_get(path: str, token: str | None = None) -> Any:
    """Perform a read-only HTTPS GET request strictly against api.github.com."""
    if not path.startswith("/"):
        path = f"/{path}"
    url = f"{GITHUB_API_BASE}{path}"
    parsed = parse.urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != "api.github.com":
        raise GitHubRepoError("Blocked non-GitHub API request.")

    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CareerLens-Static-Inspector/1.0",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    effective_token = (token or os.getenv("GITHUB_TOKEN", "")).strip()
    if effective_token:
        headers["Authorization"] = f"Bearer {effective_token}"

    req = request.Request(url, headers=headers, method="GET")
    try:
        with request.urlopen(req, timeout=12.0) as response:
            return json.loads(response.read().decode("utf-8"))
    except error.HTTPError as exc:
        if exc.code == 404:
            raise GitHubRepoError(
                "Repository was not found or is private (provide a read-only GitHub token for private repos)."
            ) from exc
        if exc.code == 403:
            raise GitHubRepoError(
                "GitHub API rate limit reached or access denied. Add GITHUB_TOKEN or retry shortly."
            ) from exc
        raise GitHubRepoError(f"GitHub API returned HTTP {exc.code}.") from exc
    except (error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise GitHubRepoError("Could not reach GitHub API right now.") from exc


def _score_file_priority(path: str) -> int:
    lower = path.lower()
    name = lower.rsplit("/", 1)[-1]
    if name in {"package.json", "pyproject.toml", "requirements.txt", "go.mod", "dockerfile"}:
        return 100
    if name == "readme.md":
        return 95
    if any(seg in lower for seg in ("/api/", "/routes/", "/routers/", "/controllers/", "/services/")):
        return 85
    if any(seg in lower for seg in ("/models/", "/schemas/", "/repositories/", "/hooks/", "/components/")):
        return 75
    if name in {"main.py", "app.py", "server.py", "app.ts", "index.ts", "index.js", "app.jsx"}:
        return 80
    _, ext = os.path.splitext(name)
    if ext in _LANGUAGE_BY_EXT:
        return 50
    return 10


def _extract_meaningful_snippet(
    *,
    repo_full_name: str,
    file_path: str,
    content: str,
) -> GitHubCodeSnippet | None:
    """Extract up to 20 redacted lines around the core logic/route/class of a file."""
    _, ext = os.path.splitext(file_path.lower())
    language = _LANGUAGE_BY_EXT.get(ext)
    if not language:
        return None

    lines = content.splitlines()
    if len(lines) < 5:
        return None

    anchor_idx = 0
    anchor_patterns = (
        re.compile(r"^\s*(?:async\s+)?def\s+(?!_)[A-Za-z0-9_]+"),
        re.compile(r"^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+[A-Za-z0-9_]+"),
        re.compile(r"^\s*(?:@router\.|@app\.|router\.(?:get|post|put|delete))"),
        re.compile(r"^\s*class\s+[A-Za-z0-9_]+"),
    )
    for idx, line in enumerate(lines):
        if any(pat.search(line) for pat in anchor_patterns):
            anchor_idx = idx
            break

    start = max(0, anchor_idx)
    end = min(len(lines), start + 20)
    raw_block = "\n".join(lines[start:end])
    redacted_block = redact_secrets(raw_block)
    for pattern in _PROMPT_INJECTION_PATTERNS:
        redacted_block = pattern.sub("[FILTERED_COMMENT]", redacted_block)

    return GitHubCodeSnippet(
        repo=repo_full_name,
        file_path=file_path,
        start_line=start + 1,
        end_line=end,
        language=language,
        code=redacted_block,
        focus_hint=f"Inspect implementation decisions, error handling, and scaling trade-offs in {file_path}.",
    )


def _detect_frameworks(file_paths: list[str], file_contents: dict[str, str]) -> list[str]:
    corpus = "\n".join(file_paths) + "\n" + "\n".join(file_contents.values())
    found: list[str] = []
    for label, pattern in _FRAMEWORK_MARKERS:
        if pattern.search(corpus):
            found.append(label)
    return found


def _evaluate_authenticity(
    *,
    repo_full_name: str,
    commit_sha: str,
    is_fork: bool,
    commits: list[dict[str, Any]],
    file_paths: list[str],
    file_contents: dict[str, str],
    detected_frameworks: list[str],
    structured_resume: StructuredResume | None = None,
    categorized_skills: CategorizedSkillResult | None = None,
) -> tuple[GitHubAuthenticitySignals, list[str]]:
    commit_count = len(commits)
    commit_messages = [
        str((item.get("commit") or {}).get("message") or "").strip().lower()
        for item in commits
    ]
    non_empty_code_files = [
        p for p in file_paths if os.path.splitext(p.lower())[1] in _LANGUAGE_BY_EXT
    ]
    has_tests = any(
        "test" in p.lower() or "spec" in p.lower() or "pytest" in p.lower()
        for p in file_paths
    )
    has_docker_or_ci = any(
        "dockerfile" in p.lower()
        or "docker-compose" in p.lower()
        or ".github/workflows/" in p.lower()
        for p in file_paths
    )
    combined_code = "\n".join(file_contents.values()).lower()
    has_error_handling = any(
        token in combined_code
        for token in ("try:", "except ", "catch (", "httpexception", "raise ", "onerror")
    )

    single_bulk_dump = False
    if commit_count <= 2 and len(non_empty_code_files) >= 6:
        single_bulk_dump = True
    elif commit_count <= 3 and any(
        msg.startswith(("initial commit", "first commit", "upload", "add files via upload"))
        for msg in commit_messages
    ) and len(non_empty_code_files) >= 8:
        single_bulk_dump = True

    incremental_development = commit_count >= 5 and not single_bulk_dump

    # Cross-check resume skills against repository evidence
    resume_skill_names: list[str] = []
    if categorized_skills and categorized_skills.skills:
        resume_skill_names.extend(s.name for s in categorized_skills.skills if s.name)
    elif structured_resume and structured_resume.skills:
        resume_skill_names.extend(structured_resume.skills)

    repo_corpus = (
        " ".join(detected_frameworks) + " " + " ".join(file_paths) + " " + combined_code
    ).lower()
    verified_skills: list[str] = []
    unverified_skills: list[str] = []
    for skill in dict.fromkeys(resume_skill_names):
        token = skill.strip().lower()
        if not token or len(token) < 2:
            continue
        if token in repo_corpus:
            verified_skills.append(skill)
        else:
            unverified_skills.append(skill)

    flags: list[str] = []
    if is_fork:
        flags.append("Repository is forked; verify original candidate commits vs upstream template.")
    if single_bulk_dump:
        flags.append(
            f"Bulk upload pattern detected ({commit_count} commits across {len(non_empty_code_files)} source files); probe line-by-line authorship."
        )
    if not has_tests:
        flags.append("No automated unit or integration test suite detected in repository.")
    if not has_error_handling and len(non_empty_code_files) >= 3:
        flags.append("Limited explicit exception/error handling observed in sampled source files.")
    if len(unverified_skills) >= 3:
        flags.append(
            f"Resume lists {len(unverified_skills)} skills not observed in this repository; cross-check via scenario questions."
        )

    if single_bulk_dump or is_fork:
        verdict = "surface_or_template"
    elif incremental_development and has_tests and len(detected_frameworks) >= 2:
        verdict = "verified_depth"
    elif len(non_empty_code_files) >= 3 and len(detected_frameworks) >= 1:
        verdict = "moderate_evidence"
    else:
        verdict = "unverified_claims"

    missing_practices: list[str] = []
    if not has_tests:
        missing_practices.append(f"Automated Testing (Pytest/Vitest) for {repo_full_name}")
    if not has_error_handling:
        missing_practices.append(f"Defensive Error Boundaries & Exception Handling in {repo_full_name}")
    if not has_docker_or_ci:
        missing_practices.append(f"CI/CD & Container Reproducibility for {repo_full_name}")

    signals = GitHubAuthenticitySignals(
        repo_full_name=repo_full_name,
        commit_sha=commit_sha,
        analyzed_commit_count=commit_count,
        is_fork=is_fork,
        single_bulk_dump_suspected=single_bulk_dump,
        incremental_development=incremental_development,
        has_tests=has_tests,
        has_error_handling=has_error_handling,
        has_docker_or_ci=has_docker_or_ci,
        detected_frameworks=detected_frameworks,
        verified_resume_skills=verified_skills[:12],
        unverified_resume_skills=unverified_skills[:12],
        complexity_verdict=verdict,
        authenticity_flags=flags,
    )
    return signals, missing_practices


class GitHubRepoService:
    """Read-only GitHub repository inspector with commit caching, secret redaction, and authenticity checks."""

    def __init__(
        self,
        db: Session,
        http_get: Callable[[str, str | None], Any] | None = None,
    ) -> None:
        self.db = db
        self._http_get = http_get or _default_github_get

    @staticmethod
    def oauth_status() -> dict[str, Any]:
        client_id = os.getenv("GITHUB_CLIENT_ID", "").strip()
        client_secret = os.getenv("GITHUB_CLIENT_SECRET", "").strip()
        return {
            "oauth_configured": bool(client_id and client_secret),
            "client_id": client_id if client_id else None,
            "scopes": ["read:user", "repo"],
        }

    def list_public_repos_for_username(
        self,
        username: str,
        *,
        github_token: str | None = None,
        limit: int = 8,
    ) -> list[GitHubRepoSummary]:
        clean_user = (username or "").strip().lstrip("@")
        if not _OWNER_OR_REPO_RE.match(clean_user):
            raise GitHubRepoError("Invalid GitHub username.")
        raw_repos = self._http_get(
            f"/users/{parse.quote(clean_user)}/repos?sort=updated&per_page={min(max(limit, 1), 20)}",
            github_token,
        )
        if not isinstance(raw_repos, list):
            return []
        return [
            GitHubRepoSummary(
                full_name=str(item["full_name"]),
                html_url=str(item["html_url"]),
                description=item.get("description"),
                language=item.get("language"),
                stargazers_count=int(item.get("stargazers_count") or 0),
                fork=bool(item.get("fork")),
                private=bool(item.get("private")),
                source="github_profile",
            )
            for item in raw_repos
            if isinstance(item, dict) and item.get("full_name") and item.get("html_url")
        ]

    def inspect_repository(
        self,
        repo_ref: str,
        *,
        resume_id: int | None = None,
        structured_resume: StructuredResume | None = None,
        categorized_skills: CategorizedSkillResult | None = None,
        github_token: str | None = None,
    ) -> GitHubRepoDossierPayload:
        owner, repo = parse_github_repo_identifier(repo_ref)
        repo_full_name = f"{owner}/{repo}"

        repo_meta = self._http_get(f"/repos/{owner}/{repo}", github_token)
        if not isinstance(repo_meta, dict):
            raise GitHubRepoError("Unexpected response when fetching repository metadata.")

        default_branch = str(repo_meta.get("default_branch") or "main")
        is_fork = bool(repo_meta.get("fork"))
        is_private = bool(repo_meta.get("private"))
        html_url = str(repo_meta.get("html_url") or f"https://github.com/{repo_full_name}")

        commits = self._http_get(
            f"/repos/{owner}/{repo}/commits?sha={parse.quote(default_branch)}&per_page=15",
            github_token,
        )
        if not isinstance(commits, list) or not commits:
            commit_sha = default_branch
            commits_list: list[dict[str, Any]] = []
        else:
            commit_sha = str(commits[0].get("sha") or default_branch)
            commits_list = [c for c in commits if isinstance(c, dict)]

        # Return cached dossier when commit SHA matches
        cached_row = None
        try:
            stmt = select(GitHubRepoDossier).where(
                GitHubRepoDossier.repo_full_name == repo_full_name,
                GitHubRepoDossier.commit_sha == commit_sha,
            )
            cached_row = self.db.scalar(stmt)
        except Exception as exc:
            rollback = getattr(self.db, "rollback", None)
            if callable(rollback):
                rollback()
            _LOGGER.warning(
                "Could not query GitHub dossier cache for %s: %s",
                repo_full_name,
                exc,
            )
            cached_row = None
        if cached_row is not None and isinstance(cached_row.dossier_json, dict) and cached_row.dossier_json:
            payload = GitHubRepoDossierPayload.model_validate(cached_row.dossier_json)
            if structured_resume is not None or categorized_skills is not None:
                # Re-score only resume skill alignment while preserving structural signals from full tree
                recomputed_signals, _ = _evaluate_authenticity(
                    repo_full_name=repo_full_name,
                    commit_sha=commit_sha,
                    is_fork=payload.authenticity_signals.is_fork,
                    commits=commits_list,
                    file_paths=payload.key_files,
                    file_contents={s.file_path: s.code for s in payload.code_snippets},
                    detected_frameworks=payload.detected_frameworks,
                    structured_resume=structured_resume,
                    categorized_skills=categorized_skills,
                )
                payload.authenticity_signals.verified_resume_skills = recomputed_signals.verified_resume_skills
                payload.authenticity_signals.unverified_resume_skills = recomputed_signals.unverified_resume_skills
            payload.cached = True
            return payload

        tree_data = self._http_get(
            f"/repos/{owner}/{repo}/git/trees/{parse.quote(commit_sha)}?recursive=1",
            github_token,
        )
        tree_entries = (
            tree_data.get("tree", []) if isinstance(tree_data, dict) else []
        )
        all_blob_paths = [
            str(entry["path"])
            for entry in tree_entries
            if isinstance(entry, dict)
            and entry.get("type") == "blob"
            and entry.get("path")
            and not is_sensitive_or_ignored_path(str(entry["path"]))
            and int(entry.get("size") or 0) <= 120_000
        ]

        ranked_paths = sorted(
            all_blob_paths,
            key=lambda p: (-_score_file_priority(p), len(p), p),
        )[:10]

        def fetch_file(path):
            try:
                response = self._http_get(
                    f"/repos/{owner}/{repo}/contents/{parse.quote(path)}?ref={parse.quote(commit_sha)}",
                    github_token,
                )
                encoded = response.get("content") if isinstance(response, dict) else None
                if isinstance(encoded, str) and encoded.strip():
                    decoded = base64.b64decode(encoded).decode("utf-8", errors="ignore")
                    return redact_secrets(decoded[:6000])
            except (GitHubRepoError, ValueError):
                pass
            return ""

        # Only network reads run concurrently. Keep ranking and database writes ordered.
        file_contents: dict[str, str] = {}
        remaining = 40_000
        with ThreadPoolExecutor(max_workers=4) as pool:
            for path, text in zip(ranked_paths, pool.map(fetch_file, ranked_paths)):
                if text and remaining:
                    file_contents[path] = text[:remaining]
                    remaining -= len(file_contents[path])

        detected_frameworks = _detect_frameworks(all_blob_paths, file_contents)
        snippets: list[GitHubCodeSnippet] = []
        for path, text in file_contents.items():
            if len(snippets) >= 4:
                break
            snippet = _extract_meaningful_snippet(
                repo_full_name=repo_full_name,
                file_path=path,
                content=text,
            )
            if snippet is not None:
                snippets.append(snippet)

        signals, missing_practices = _evaluate_authenticity(
            repo_full_name=repo_full_name,
            commit_sha=commit_sha,
            is_fork=is_fork,
            commits=commits_list,
            file_paths=all_blob_paths,
            file_contents=file_contents,
            detected_frameworks=detected_frameworks,
            structured_resume=structured_resume,
            categorized_skills=categorized_skills,
        )

        readme_key = next(
            (p for p in file_contents if p.lower().endswith("readme.md")),
            None,
        )
        readme_isolated = (
            isolate_untrusted_text(file_contents[readme_key][:900], source=f"{repo_full_name}/{readme_key}")
            if readme_key
            else None
        )

        arch_summary = (
            f"{repo_full_name} ({repo_meta.get('language') or 'Multi-language'}) implements "
            f"{', '.join(detected_frameworks[:6]) if detected_frameworks else 'custom source modules'} across "
            f"{len(all_blob_paths)} inspected files on branch '{default_branch}' "
            f"({signals.analyzed_commit_count} recent commits analyzed; tests={'yes' if signals.has_tests else 'no'})."
        )

        dossier_payload = GitHubRepoDossierPayload(
            repo_full_name=repo_full_name,
            repo_url=html_url,
            default_branch=default_branch,
            commit_sha=commit_sha,
            primary_language=repo_meta.get("language"),
            detected_frameworks=detected_frameworks,
            key_files=ranked_paths,
            architectural_summary=arch_summary,
            code_snippets=snippets,
            missing_engineering_practices=missing_practices,
            authenticity_signals=signals,
            readme_excerpt_isolated=readme_isolated,
            cached=False,
        )

        # Persist cache safely (no tokens stored)
        try:
            row = GitHubRepoDossier(
                resume_id=resume_id,
                repo_full_name=repo_full_name,
                repo_url=html_url,
                commit_sha=commit_sha,
                default_branch=default_branch,
                is_fork=is_fork,
                is_private=is_private,
                dossier_json=dossier_payload.model_dump(mode="json"),
            )
            self.db.add(row)
            self.db.commit()
        except Exception as exc:
            self.db.rollback()
            _LOGGER.warning("Could not cache GitHub dossier for %s: %s", repo_full_name, exc)

        return dossier_payload
