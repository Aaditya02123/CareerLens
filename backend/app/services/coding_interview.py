"""Turn one finalized solution into an ordinary personal interview and scorecard."""
from fastapi import HTTPException
from sqlalchemy.orm import Session
from app.core.security import require_owned_resume
from app.models.coding import work
from app.models.interview_blueprint import BlueprintQuestionDraft, InterviewBlueprintConfig
from app.repositories.interview_blueprint_repository import InterviewBlueprintRepository
from app.repositories.resume_analysis_repository import ResumeAnalysisRepository
from app.services.interview_blueprint_service import _blueprint_rubric
from app.services.practice_role import practice_role
from app.services.interview_execution_service import InterviewExecutionService
from app.services.llm.errors import AIConfigurationError, AIProviderError
from app.services.llm.interview_llama import _ask
from app.services.llm.router_generator import get_generation_provider
from app.services.organizations import require, found, commit
from app.services.usage import counted


@counted("interviews")
def generate(statement, result):
    evidence = dict(problem=statement["description"][:2000], constraints=statement["constraints"][:1000],
                    language=result["language"], solution=result["source_code"][:5500],
                    source_truncated=len(result["source_code"]) > 5500,
                    passed=result["passed_tests"], total=result["total_tests"],
                    sample_verdicts=[s["verdict"] for s in result["samples"]])
    failure = result["passed_tests"] < result["total_tests"]
    prompts = [
        "Ask what the actual submitted expression outputs on a small concrete input, and why. "
        "Quote one exact expression from the program. Do not assume any extra operations or state changes.",
        "Ask the author to justify BOTH time and auxiliary space complexity of this implementation "
        "as input grows. Use the words time and space.",
        ("Ask how to reproduce and debug a failed test using a proposed edge case. "
         "Include the word failure. Never claim to know a hidden test." if failure else
         "Ask the author to propose a boundary test and predict the output for this program."),
    ]
    try:
        provider = get_generation_provider("questions")
        questions = []
        for index, task in enumerate(prompts):
            instruction = ("Write one self-contained coding interview question in 15 to 35 words. "
                           "Address the candidate as you. Do not answer it. End with a question mark. " + task)
            for attempt in range(2):
                response = _ask(provider, instruction, evidence,
                                {"question": {"type":"string", "minLength":12, "maxLength":400}})
                question = response["question"].strip()
                lower = question.lower()
                if (question.endswith("?") and len(question.split()) >= 7 and question not in questions
                        and (index != 0 or "complexity" not in lower)
                        and (index != 1 or ("time" in lower and "space" in lower))
                        and (index != 2 or any(s in lower for s in ("test", "fail", "boundary", "edge", "debug")))):
                    questions.append(question)
                    break
                instruction += " Your last question missed the task. Be specific. " + task
            else:
                raise AIProviderError("Invalid interview")
        return questions
    except (AIConfigurationError, AIProviderError):
        raise HTTPException(503, "AI questions unavailable. Check AI permissions and retry. Your submission is saved.") from None


def start(service, key, resume_id):
    db = service.db
    record = found(service.my_work(key))
    require(record.result, 409, "Submit your solution first.")
    if record.interview_id:
        return {"id": record.interview_id}
    require_owned_resume(resume_id, service.user, db)
    require(ResumeAnalysisRepository(db).get_by_resume_id(resume_id) is not None, 409, "Analyze the resume first.")
    statement = service.version(key).statement
    result = record.result
    db.rollback()
    questions = generate(statement, result)
    service.access()
    require_owned_resume(resume_id, service.user, db)
    locked = found(service.my_work(key, True))
    require(locked.id == record.id and locked.result == result, 409, "Submission changed.")
    if locked.interview_id:
        return {"id": locked.interview_id}
    title = "Coding - " + statement["title"]
    topics = ["Algorithm design", "Time and space complexity", "Edge cases and debugging"]
    config = InterviewBlueprintConfig(focus_competencies=topics)
    _, competencies, rubric = _blueprint_rubric(config, practice_role(title))
    source = result["source_code"]
    context = dict(language=result["language"], code=source, file_path=statement["title"],
                   repo="Final submission", start_line=1, end_line=source.count("\n")+1,
                   focus_hint=f"{result['passed_tests']} of {result['total_tests']} tests passed. Correctness {result['score']}/100.")
    drafts = [BlueprintQuestionDraft(
        question_id=f"coding-{i}", question=q, category="problem_solving", difficulty=statement["difficulty"],
        target_competency=topics[i], assessment_objective=topics[i], relevance_reason="Submitted solution",
        expected_answer_topics=[topics[i], *statement["skills"]], code_context=context,
        rubric_criteria=[r.criterion_id for r in rubric if not r.criterion_id.startswith("project_")],
        estimated_response_seconds=150, follow_up_allowed=True) for i,q in enumerate(questions)]
    # Existing repositories commit each lifecycle step. Join them to one outer transaction.
    with Session(bind=db.connection(), join_transaction_mode="create_savepoint") as nested:
        blueprint = InterviewBlueprintRepository(nested).create(
            resume_id=resume_id, job_id=None, target_role=title, interview_type="technical",
            difficulty=statement["difficulty"], duration_minutes=10, question_count=3,
            competencies=competencies, questions=drafts, rubric=rubric)
        execution = InterviewExecutionService(nested)
        sid = execution.create_session(blueprint.id).id
        execution.start_session(sid)
    service.bank.change(work, locked.id, interview_id=sid)
    commit(db)
    return {"id":sid}
