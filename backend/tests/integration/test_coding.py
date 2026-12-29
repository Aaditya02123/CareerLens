import json
from uuid import uuid4
from types import SimpleNamespace
from sqlalchemy.orm import Session

from app.models.resume import Resume
from app.models.resume_analysis import ResumeAnalysis
from app.models.interview_execution import InterviewCodeSubmission
from app.services import code_execution_service as runner, coding_interview
from .test_organizations import tenant


def test_coding_lifecycle(tenant, monkeypatch):
    call, join, a, b, engine = tenant
    d = call(1, "POST", a+"/departments", 201, name="CS")["id"]
    c = call(1, "POST", a+"/cohorts", 201, name="Group", department_id=d)["id"]
    join(a, 3, "placement_officer")
    mid = join(a, 4, cohort_id=c)
    join(a, 5)
    other = join(b, 6, actor=2)
    root = a.replace("organizations","coding")
    draft = dict(title="Echo", description="Echo one line", input_format="Line", output_format="Line",
                 constraints="One word", skills=["Strings"], scoring="weighted", difficulty="easy",
                 solutions={"python":"print(input()) # REFERENCE"},
                 samples=[dict(stdin="sample", expected="sample")],
                 hidden=[dict(stdin="SECRET", expected="SECRET", points=3)])
    call(4,"POST",root,403,**draft)
    call(3,"POST",root,422,**dict(draft, hidden=draft["samples"]))
    key = call(3,"POST",root,201,**draft)["id"]
    path = f"{root}/{key}"
    monkeypatch.delenv("PISTON_URL",raising=False)
    call(1,"POST",path+"/verify/python",503)
    call(1,"POST",path+"/publish",409)
    monkeypatch.setenv("PISTON_URL","https://runner.example")
    monkeypatch.setenv("PISTON_TOKEN","x"*32)
    monkeypatch.setenv("PISTON_VERIFIED_RUNTIMES",'{"python":"3.12.0"}')

    def piston(url, data, headers, timeout):
        payload = json.loads(data)
        assert "expected" not in payload and payload["run_cpu_time"] <= 2000
        assert "SECRET" not in payload["files"][0]["content"]
        text = payload["stdin"]
        if text == "SECRET" and "REFERENCE" not in payload["files"][0]["content"]:
            text = "SECRET copy"
        return {"version":"3.12.0", "run":{"code":0, "stdout":text, "stderr":payload["stdin"], "wall_time":12}}

    monkeypatch.setattr(runner,"post_json",piston)
    call(3,"POST",path+"/verify/python")
    call(1,"POST",path+"/publish")
    call(2,"POST",b.replace("organizations","coding")+f"/{key}/assign",404,member_id=other)
    call(3,"POST",path+"/assign",404, member_id=other)
    assert call(3,"POST",path+"/assign",cohort_id=c)["added"] == 1
    assert call(3,"POST",path+"/assign",member_id=mid)["added"] == 0
    assert not call(5,"GET",root)["questions"]
    assert "SECRET" not in str(call(4,"GET",root))
    program = dict(source_code="print('sample')", language="python", action="submit")
    call(5,"POST",path+"/attempt",404,**program)
    call(4,"POST",path+"/attempt",422,score=100,**program)
    assert call(4,"POST",path+"/attempt",**dict(program,action="run"))["total_tests"] == 1
    result = call(4,"POST",path+"/attempt",**program)
    assert result["score"] == 25 and result["passed_tests"] == 1
    assert "SECRET" not in str(result)
    call(4,"POST",path+"/attempt",409,**program)
    assert "REFERENCE" not in str(call(4,"GET",root))
    assert "SECRET" not in str(call(4,"GET",root))
    assert call(1,"GET",root)["questions"][0]["assignments"][0]["score"] == 25
    call(1,"POST",root,201,previous=key,**draft)
    call(1,"POST",root,409,previous=key,**draft)
    assert len(call(4,"GET",root)["questions"]) == 1
    with Session(engine) as db, db.begin():
        resume = Resume(user_id=4, original_filename="practice.pdf", stored_filename=uuid4().hex,
                        content_type="application/pdf")
        db.add(resume)
        db.flush()
        rid = resume.id
        db.add(ResumeAnalysis(resume_id=rid, structured_resume={}, categorized_skills={"skills":[]}))
    prompts = iter(["How does the print call transform the supplied input?",
                    "What are the time and auxiliary space requirements here?",
                    "How would you debug this failed test with a new input?"])
    def generate(prompt, **kwargs):
        assert "SECRET" not in prompt and "REFERENCE" not in prompt
        assert json.loads(prompt)["passed"] == 1
        return json.dumps(dict(question=next(prompts)))
    monkeypatch.setattr(coding_interview,"get_generation_provider",lambda _:SimpleNamespace(generate_structured=generate))
    monkeypatch.setattr("app.services.interview_execution_service.prepare_exemplar",lambda *_:None)
    monkeypatch.setattr("app.services.interview_execution_service.warm_documentation",lambda *_:None)
    sid = call(4,"POST",path+"/interview",resume_id=rid)["id"]
    assert sid == call(4,"POST",path+"/interview",resume_id=rid)["id"]
    session = f"/interview-preparation/sessions/{sid}"
    call(1,"GET",session,403)
    call(4,"POST",session+"/answers",201,answer="I printed a constant.")
    with Session(engine) as db:
        saved = db.query(InterviewCodeSubmission).one()
        assert saved.passed_tests == 1 and saved.total_tests == 2 and saved.stderr == ""


def test_personal_bank_and_failed_verification(tenant, monkeypatch):
    call, join, a, b, engine = tenant
    draft = dict(title="Echo", description="Echo one line", input_format="Line", output_format="Line",
                 constraints="One word", skills=["Strings"], scoring="all_or_nothing", difficulty="easy",
                 solutions={"python":"print(input())"}, samples=[dict(stdin="a", expected="a")],
                 hidden=[dict(stdin="b", expected="b")])
    call(1,"POST","/coding/0",403,**draft)
    key = call(8,"POST","/coding/0",201,**draft)["id"]
    path = f"/coding/0/{key}"
    monkeypatch.setenv("PISTON_URL","https://runner.example")
    monkeypatch.setenv("PISTON_TOKEN","x"*32)
    monkeypatch.setenv("PISTON_VERIFIED_RUNTIMES",'{"python":"3.12.0"}')
    def response(url, data, headers, timeout):
        payload = json.loads(data)
        out = payload["stdin"] if payload["files"][0]["content"]=="print(input())" else "a"
        return {"version":"3.12.0", "run":{"code":0, "stdout":out, "stderr":"", "wall_time":1}}

    monkeypatch.setattr(runner,"post_json",lambda *_: {"version":"3.12.0",
        "compile":{"code":1, "stdout":"", "stderr":"compiler error"}})
    assert call(8,"POST",path+"/verify/python")["passed_tests"] == 0
    call(8,"POST",path+"/publish",409)
    assert call(4,"GET","/coding/0")["questions"] == []
    monkeypatch.setattr(runner,"post_json",response)
    call(8,"POST",path+"/verify/python")
    call(8,"POST",path+"/publish")
    assert "solutions" not in call(4,"GET","/coding/0")["questions"][0]
    body = dict(language="python", source_code="print(1)", action="submit")
    result = call(4,"POST",path+"/attempt",**body)
    assert result["passed_tests"] == 1 and result["score"] == 0
    assert "result" not in call(5,"GET","/coding/0")["questions"][0]
    assert call(4,"GET","/coding/0")["questions"][0]["result"]["score"] == 0
