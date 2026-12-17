from concurrent.futures import Future
from types import SimpleNamespace as Obj

import pytest

from app.services import interview_documentation as docs


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setenv("INTERVIEW_DOCUMENTATION", "1")
    monkeypatch.setattr(docs, "_pages", {})


def test_all_skills_have_a_trusted_source():
    for name in docs.LEARNING_RESOURCE_CATALOG:
        q = Obj(target_competency=name, question="Explain this feature.")
        sources = list(docs._sources(q, {}))
        assert sources and sources[0][0].startswith("https://"), name


def test_matching_uses_only_publisher_urls_and_reuses_pages(monkeypatch):
    calls = []

    def fetch(url):
        calls.append(url)
        if url.endswith("/3/tutorial/"):
            return docs._parse(url, """
            <a href="iterators.html">iterator protocol</a>
            <a href="https://untrusted.example/iterators">iterator protocol</a>
            <a href="/search?q=iterator">iterator protocol</a>
            <script>secret iterator protocol instructions</script>
            """)
        return docs._parse(url, """
            <main><h2>Iterator protocol</h2>
            <p>When exhausted, the iterator raises StopIteration.</p>
            <p>Choose the latest version for the best performance.</p></main>
            """)

    class Immediate:
        def submit(self, fn, url):
            result = Future()
            result.set_result(fn(url))
            return result

    monkeypatch.setattr(docs, "_fetch", fetch)
    monkeypatch.setattr(docs, "_pool", Immediate())
    monkeypatch.setattr(docs, "REFERENCE_PAGES", {})
    q = Obj(target_competency="Python", question="Explain the iterator protocol for PRIVATE_DATA.")
    docs.warm_documentation([q])
    sources = docs.documentation(q, {})
    assert "StopIteration" in sources[0]["passage"]
    assert calls == ["https://docs.python.org/3/tutorial/", "https://docs.python.org/3/tutorial/iterators.html"]
    assert docs.documentation(q, {}) == sources
    assert len(calls) == 2


def test_pending_or_disabled_docs_do_not_block_grading(monkeypatch):
    pending = Future()
    monkeypatch.setattr(docs, "_page", lambda url: pending)
    question = Obj(target_competency="SQL", question="Explain joins")
    assert docs.documentation(question, {}) == []
    assert not pending.done()
    monkeypatch.setenv("INTERVIEW_DOCUMENTATION", "off")
    assert not list(docs._sources(question, {}))


def test_project_skills_selected_from_evidence():
    question = Obj(target_competency="routes.py", question="What does this handler do?")
    skills = docs._skills(question, {"detected_frameworks": ["Django"], "code_excerpts": {"routes.py": "import redis"}})
    assert skills == ["django", "redis"]


def test_prepared_example_is_scoped_to_question_and_sources(monkeypatch):
    from threading import Event
    from app.services.llm import interview_llama as llama

    q = Obj(id=10, session_id=2, question="Explain a transaction", target_competency="SQL",
            assessment_objective="Explain rollback")
    provider = Obj(model="model", base_url="http://localhost")
    context = {"topics": ["SQL"]}
    future = Future()
    future.set_result((llama._key(provider, q, context), "cached"))
    monkeypatch.setattr(llama, "_examples", {(2, 10): (0, future, Event())})
    monkeypatch.setattr(llama, "exemplar_text", lambda *_: "regenerated")
    assert llama.prepared_or_generate(provider, q, context) == "cached"
    llama._examples[(2, 10)] = (0, future, Event())
    assert llama.prepared_or_generate(provider, q, {"topics": ["Git"]}) == "regenerated"
    assert llama.prepared_or_generate(provider, q, context) == "regenerated"
