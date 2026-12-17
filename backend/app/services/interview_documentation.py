"""Retrieve public publisher passages. All matching runs locally, never in a search URL."""
import logging
import math
import os
import re
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, wait
from threading import Lock
from urllib.parse import urljoin, urlsplit

import httpx
from bs4 import BeautifulSoup

from app.data.learning_resource_catalog import LEARNING_RESOURCE_CATALOG, get_learning_resources

# Publisher indexes do not always link to the deeper API reference.
# These are additional navigation links, never answers or grading rules.
REFERENCE_PAGES = {
    "https://docs.python.org/3/tutorial/": {
        "https://docs.python.org/3/howto/functional.html": "generator lazy iterator memory",
        "https://docs.python.org/3/library/stdtypes.html": "str strip lower string split upper dict set list",
        "https://docs.python.org/3/library/asyncio-dev.html": "async concurrent blocking code event loop",
        "https://docs.python.org/3/library/asyncio-task.html": "async tasks concurrent await cancellation",
    },
    "https://react.dev/learn": {
        "https://react.dev/reference/react/useEffect": "useEffect cleanup race condition fetching data",
    },
    "https://git-scm.com/book/en/v2": {
        "https://git-scm.com/docs/git-revert": "revert commit undo shared branch",
    },
    "https://www.postgresql.org/docs/current/tutorial-sql.html": {
        "https://www.postgresql.org/docs/current/queries-table-expressions.html": "left inner join tables",
    },
    "https://scikit-learn.org/stable/user_guide.html": {
        "https://scikit-learn.org/stable/modules/model_evaluation.html": "classification accuracy precision recall metrics",
    },
}

log = logging.getLogger(__name__)
_pool = ThreadPoolExecutor(max_workers=5, thread_name_prefix="interview-docs")
_lock = Lock()
_pages = {}
_STOP = set("how what why when which where who can should could would does did are was the and for this "
            "that from have has with into your you about using use used explain cause question example "
            "given one two project application endpoint technical skill task design specific".split())


def _terms(text):
    words = re.findall(r"[a-z][a-z0-9]{2,}", re.sub(r"([a-z])([A-Z])", r"\1 \2", text).lower())
    return {re.sub(r"(?:ing|ed|ent|ency|s)$", "", w) if len(w) > 5 else w for w in words if w not in _STOP}


def _skills(question, project):
    labels = [getattr(question, "target_competency", ""), *project.get("topics", [])]
    text = " ".join([question.question, getattr(question, "assessment_objective", "") or ""])
    code = " ".join(project.get("code_excerpts", {}).values())
    hints = [*project.get("detected_frameworks", []), project.get("resume_claim", ""), code]
    found = []
    for label in [*labels, text, *hints]:
        if not isinstance(label, str):
            continue
        direct = get_learning_resources(label)
        if direct:
            found.append(direct[0].skill)
        else:
            for name in LEARNING_RESOURCE_CATALOG:
                if len(name) > 2 and re.search(r"(?<!\w)" + re.escape(name) + r"(?!\w)", label, re.I):
                    found.append(name)
    return list(dict.fromkeys(found))[:2]


def _parse(url, content):
    soup = BeautifulSoup(content, "html.parser")
    for tag in soup.select("script, style, footer, form, noscript, [hidden]"):
        tag.decompose()
    links = {}
    for link in soup.select("a[href]")[:2500]:
        try:
            target = urljoin(url, link["href"]).split("#")[0]
            parts = urlsplit(target)
        except (ValueError, TypeError):
            continue
        if (parts.scheme == "https" and parts.netloc == urlsplit(url).netloc
                and not parts.query and target != url and len(target) < 350):
            title = link.get_text(" ", strip=True)[:120]
            if len(title) > len(links.get(target, "")):
                links[target] = title
    root = soup.find("main") or soup.find("article") or soup
    for tag in root.select("nav, aside, header"):
        tag.decompose()
    passages = []
    heading = ""
    for node in root.select("h2, h3, h4, dt, p, li, dd"):
        if node.name in {"h2", "h3", "h4", "dt"}:
            heading = node.get_text(" ", strip=True)[:85]
            continue
        if node.find(["p", "li"]):
            continue
        line = " ".join(node.get_text(" ", strip=True).split())
        if len(line) >= 45:
            passages.append((heading + " — " if heading else "") + line[:540])
    return links, passages[:1000]


def _fetch(url, remaining_redirects=2):
    try:
        with httpx.stream("GET", url, timeout=4, follow_redirects=False) as response:
            if response.is_redirect and remaining_redirects:
                target = urljoin(url, response.headers.get("location", ""))
                parts = urlsplit(target)
                if parts.scheme == "https" and parts.netloc == urlsplit(url).netloc and not parts.query:
                    return _fetch(target, remaining_redirects - 1)
            if response.status_code != 200 or "html" not in response.headers.get("content-type", ""):
                return {}, []
            body = bytearray()
            for chunk in response.iter_bytes(65536):
                body.extend(chunk)
                if len(body) > 3_000_000:
                    return {}, []
        return _parse(url, bytes(body))
    except Exception:  # A malformed publisher page must not fail an interview.
        log.debug("Documentation unavailable for %s", url)
        return {}, []


def _page(url):
    with _lock:
        now = time.monotonic()
        entry = _pages.get(url)
        if entry:
            created, future = entry
            if not future.done() or now - created < (21600 if any(future.result()) else 120):
                return future
        if len(_pages) >= 128:
            oldest = next((key for key, (_, task) in _pages.items() if task.done()), None)
            if not oldest:
                return None
            del _pages[oldest]
        future = _pool.submit(_fetch, url)
        _pages[url] = now, future
        return future


def _rank_links(terms, links):
    def score(item):
        target, title = item
        return len(terms & _terms(title)) * 2 + len(terms & _terms(urlsplit(target).path))
    return [target for target, title in sorted(links, key=score, reverse=True)[:2]
            if score((target, title)) > 0]


def _sources(question, project):
    if os.getenv("INTERVIEW_DOCUMENTATION", "1").lower() in {"0", "off", "false"}:
        return
    for skill in _skills(question, project):
        docs = [r.url for r in get_learning_resources(skill)
                if r.resource_type == "official_docs" and r.url.startswith("https://")]
        if docs:
            query = question.question + " " + (getattr(question, "assessment_objective", "") or "")
            code = " ".join(project.get("code_excerpts", {}).values())
            query += " " + " ".join(re.findall(r"\.(\w+)\(", code))
            terms = _terms(re.sub(r"(?<!\w)" + re.escape(skill) + r"(?!\w)", " ", query, flags=re.I))
            terms -= _terms(skill) | _terms(skill.upper()) | _terms(getattr(question, "target_competency", "") or "")
            yield docs[0], frozenset(terms)
            # A question may span a framework and a language. Match related
            # reference titles locally even when the language isn't in its label.
            related = [(len(terms & _terms(title)), url) for index, links in REFERENCE_PAGES.items()
                       if index != docs[0] for url, title in links.items()]
            count, url = max(related, default=(0, ""))
            if count >= 3:
                yield url, frozenset(terms)


def _children(url, terms, future):
    if any(url in pages for pages in REFERENCE_PAGES.values()):
        return []
    links, _ = future.result()
    return _rank_links(terms, {**links, **REFERENCE_PAGES.get(url, {})}.items())


def warm_documentation(questions):
    """Enqueue only immutable public URLs and search terms, never ORM records."""
    for question in questions:
        source = getattr(question, "blueprint_question", None) or question
        code = getattr(source, "code_context", None) or {}
        context = {"code_excerpts": {"snippet": code.get("code") or ""},
                   "resume_claim": getattr(question, "supporting_resume_evidence", "") or "",
                   "topics": [*(getattr(source, "expected_answer_topics", None) or []), code.get("language") or ""]}
        for url, terms in _sources(question, context):
            def enqueue(future, url=url, terms=terms):
                for target in _children(url, terms, future):
                    _page(target)
            task = _page(url)
            if task:
                task.add_done_callback(enqueue)


def documentation(question, project):
    """Read warm pages; bound the total cold network wait independently of skill count."""
    roots = [(url, terms, _page(url)) for url, terms in _sources(question, project)]
    roots = [entry for entry in roots if entry[2]]
    if not roots:
        return []
    wait([task for _, _, task in roots], timeout=0.12)
    ranked = {}
    loaded = {}
    for url, terms, task in roots:
        if not task.done():
            continue
        candidates = []
        counts = Counter()
        for target in [url, *_children(url, terms, task)]:
            page = _page(target)
            if not page or not page.done():
                continue
            loaded[target] = page.result()[1]
            for passage in loaded[target]:
                overlap = terms & _terms(passage)
                counts.update(overlap)
                if len(overlap) >= min(2, len(terms)) and overlap:
                    candidates.append((overlap, target, passage))
        for overlap, target, passage in candidates:
            # Distinctive terms carry more weight than words repeated across a whole tutorial.
            score = 2 * len(overlap) + sum(math.log(1 + len(candidates) / counts[word]) for word in overlap)
            score += len(terms & _terms(passage.partition(" — ")[-1][:120]))
            heading = passage.partition(" — ")[0]
            score += 1.5 * len(terms & _terms(heading)) if " — " in passage else 0
            ranked[passage] = (score, target)
    if not ranked:
        return []
    best = max(ranked, key=lambda line: ranked[line][0])
    url = ranked[best][1]
    lines = [best]
    # Keep the recommended action with its rationale, avoiding unrelated sections.
    heading, separator, _ = best.partition(" — ")
    if separator:
        passages = loaded[url]
        nearby = [line for line in passages if line.startswith(heading + separator) and line != best]
        if nearby:
            lines.append(max(nearby, key=lambda line: ranked.get(line, (0,))[0]))
    log.debug("Interview documentation source %s", url)
    return [{"url": url, "passage": line} for line in lines]
