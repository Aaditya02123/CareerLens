from types import SimpleNamespace as Obj
from datetime import datetime, timezone
import pytest
from app.services.job_ingestion import discovery as d
from app.services.job_ingestion.providers import listing, adzuna, unstop
from app.services.job_ingestion.plan import Practice


def test_extracts_skills_responsibilities_and_rejects_bad_urls():
    args = ("linkedin", "123", "Python Intern", "Example", "Remote")
    text = "<p>Build APIs with Python.</p><p>Preferred: Docker</p>"
    job = listing(*args, "https://example.org/123", text)
    assert job.work_mode == "remote" and job.experience_level == "internship"
    assert "Python" in job.required_skills and "Docker" in job.preferred_skills
    assert job.responsibilities and "<p>" not in job.description
    assert listing(*args, "javascript:alert(0)", text) is None


def test_feed_uses_only_configured_terms_and_official_adapter(monkeypatch):
    calls = []
    monkeypatch.setenv("ADZUNA_FEED_ROLES", " Analyst, Analyst,Engineer")
    monkeypatch.setattr(d, "claim_feed", lambda db: True)
    monkeypatch.setattr(d, "collect", lambda db, sources, roles, *args: calls.append((sources,roles)))
    d.refresh_feed(None)
    assert calls == [(["adzuna"],["Analyst","Engineer"])]
    monkeypatch.setattr(d, "claim_feed", lambda db: False)
    d.refresh_feed(None)
    assert len(calls) == 1


def test_url_tracking_does_not_duplicate_a_listing():
    def key(query):
        return listing("indeed", None, "Engineer", "Co", "India", "https://example.org/job?"+query,"SQL").source_job_id
    assert key("id=1&utm_source=x") == key("id=1") != key("id=2")


def test_stale_results_report_provider_outage(monkeypatch):
    from datetime import timedelta
    row = Obj(job_ids=[17], fetched_at=datetime.now(timezone.utc)-timedelta(days=2))
    monkeypatch.setattr(d, "cached", lambda *_: row)
    monkeypatch.setattr(d, "batch", lambda db, ids, mode: ids)
    def offline(*_):
        raise TimeoutError("unavailable")
    monkeypatch.setattr(d, "fetch", offline)
    warnings = set()
    db = Obj(commit=lambda: None)
    assert d.collect(db, ["indeed"], ["SQL"], d.Search(), warnings) == {17}
    assert any("unavailable" in warning for warning in warnings)
    row.fetched_at -= timedelta(days=15)
    assert not d.collect(db, ["indeed"], ["SQL"], d.Search(), warnings)


def test_impact_counts_only_crossings():
    match = lambda score: Obj(hybrid_score=score, missing_required_skills=["SQL"], matched_required_skills=["Python"])
    assert d.impact([match(.45), match(.1), match(.8)]) == dict(skills=["SQL"], additional_ready=1)


def test_cache_and_force_cooldown(monkeypatch):
    row = Obj(job_ids=[12], fetched_at=datetime.now(timezone.utc))
    monkeypatch.setattr(d, "cached", lambda *_: row)
    monkeypatch.setattr(d, "batch", lambda db, ids, mode: ids)
    monkeypatch.setattr(d, "fetch", lambda *_: pytest.fail("unexpected network request"))
    assert d.collect(Obj(commit=lambda: None), ["indeed"], ["Python"], d.Search(force_refresh=True), set()) == {12}


def test_fallback_only_for_default_search(monkeypatch):
    calls = []
    monkeypatch.setattr(d, "profile", lambda *_: Obj())
    monkeypatch.setattr(d, "collect", lambda db, sources, *args: calls.append(sources) or [])
    monkeypatch.setattr(d, "rank_jobs_for_resume", lambda *a, **kw: Obj(matches=[]))
    d.discover(None, 1, d.Search(custom_query="SQL"))
    assert calls[-1] == ["adzuna"]
    calls.clear()
    d.discover(None, 1, d.Search(custom_query="SQL", sources=["linkedin"]))
    assert calls == [["linkedin"]]


def test_http_adapters(monkeypatch):
    monkeypatch.setenv("ADZUNA_APP_ID", "test")
    monkeypatch.setenv("ADZUNA_APP_KEY", "test")
    row = dict(id=7, title="Python Intern", description="Python", redirect_url="https://example.org/job",
               seo_url="internships/python")
    payload = dict(results=[row], data=dict(data=[row]))
    monkeypatch.setattr("httpx.get", lambda *a, **kw: Obj(raise_for_status=lambda: Obj(json=lambda: payload)))
    assert next(adzuna("adzuna", "Python", "India")).source_job_id == "7"
    assert next(unstop("unstop", "Python", "India")).source_url == "https://unstop.com/internships/python"


def test_invalid_generation():
    with pytest.raises(ValueError):
        Practice(project="", questions=[])
