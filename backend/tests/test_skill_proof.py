import json
from types import SimpleNamespace as Obj

from app.models.resume import ProjectEntry, StructuredResume
from app.services.skill_proof_service import skill_facts, summarize


def test_bullets_are_not_project_names():
    resume = StructuredResume(project_entries=[
        ProjectEntry(title="Atlas — Inventory", technologies=["MongoDB"]),
        ProjectEntry(title="Atlas", raw_text="MongoDB for storage"),
        ProjectEntry(title="Implemented MongoDB indexing", raw_text="MongoDB indexes"),
        ProjectEntry(title="Delta", raw_text="Built a scheduling API with MongoDB."),
        ProjectEntry(title="Other", raw_text="Built an API with SQLite."),
    ])
    evidence = [Obj(skill="MongoDB", source_type="project", excerpt="Implemented MongoDB indexing")] * 15
    assert skill_facts(resume, "MongoDB", evidence)["projects"] == ["Atlas", "Delta"]


def test_summary_is_one_sentence_with_all_names():
    facts = {"MongoDB": {"projects": ["Atlas", "Delta", "Beta"], "experience": []}}
    sentence = "You used MongoDB in Atlas, Delta, and Beta."
    provider = Obj(generate_structured=lambda **kw: json.dumps({"MongoDB": sentence}))
    assert summarize(provider, facts) == {"MongoDB": sentence}
    provider.generate_structured = lambda **kw: '{"MongoDB":"You used MongoDB in Atlas."}'
    assert summarize(provider, facts)["MongoDB"] == "Your résumé lists MongoDB in Atlas, Delta, and Beta."
