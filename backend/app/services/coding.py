"""Versioned question review and authoritative final scoring."""
from uuid import uuid4

from fastapi import HTTPException

from app.models.coding import Case, versions as v, work as w
from app.models.interview_execution import CodeRunRequest
from app.models.organization import members, cohorts
from app.repositories.auth_repository import current_time
from app.repositories.coding import Bank
from app.services import code_execution_service as runner
from app.services.interview_provider import ProviderUnavailable
from app.services.organizations import Workspace, ADMIN, OFFICER, STUDENT, commit, found, platform, require


def execute(*args):
    try:
        return runner.evaluate(*args)
    except ProviderUnavailable as exc:
        raise HTTPException(503, str(exc)) from None


class Coding:
    def __init__(self, db, user, oid):
        self.db, self.user, self.uid, self.oid = db, user, user.id, oid or None
        self.bank = Bank(db, self.oid)
        self.access()

    def access(self, write=False):
        self.space = Workspace(self.db, self.user, self.oid, write=write) if self.oid else None
        if self.space:
            self.space.allow(ADMIN, OFFICER, STUDENT)
            self.staff = self.space.me.role in (ADMIN, OFFICER)
        else:
            self.staff = platform(self.uid)

    def finish(self, event, key):
        if self.space:
            self.space.scope.log(self.uid, "coding." + event, key)
        commit(self.db)
        return {"id": key}

    def version(self, key, lock=False):
        return found(self.bank.one(v, v.c.id == key, lock=lock))

    def my_work(self, key, lock=False):
        filters = [w.c.user_id == self.uid, w.c.version_id == key]
        if self.space:
            self.space.allow(STUDENT)
            filters.append(w.c.member_id == self.space.me.id)
        return self.bank.one(w, *filters, lock=lock)

    def catalog(self):
        runtime = runner.configured()
        assignments = self.bank.all(w, *([] if self.staff and self.space else [w.c.user_id == self.uid]))
        mine = {a.version_id:a for a in assignments if a.user_id == self.uid}
        questions = []
        for row in self.bank.all(v):
            assignment = mine.get(row.id)
            if not self.staff and (not row.published or (self.space and not assignment)):
                continue
            data = dict(id=row.id, revision=row.revision, family=row.family, published=row.published,
                        created=row.created, **row.statement, hidden_count=len(row.suite),
                        hidden_points=sum(c["points"] for c in row.suite),
                        languages=list(row.solutions), verified=row.verified,
                        enabled=[lang for lang, version in row.verified.items() if runtime.get(lang)==version])
            if self.staff:
                data.update(hidden=row.suite, solutions=row.solutions)
                if self.space:
                    data["assignments"] = [dict(member_id=a.member_id,
                       score=a.result["score"] if a.result else None) for a in assignments if a.version_id == row.id]
            if assignment:
                data.update(result=assignment.result, interview_id=assignment.interview_id)
            questions.append(data)
        return dict(staff=self.staff, runtimes=runtime, questions=questions)

    def draft(self, body):
        require(self.staff)
        parent = self.version(body.previous, True) if body.previous else None
        if parent:
            require(not self.bank.one(v, v.c.family == parent.family, v.c.revision > parent.revision),
                    409, "Create revisions from the latest version.")
        key = self.bank.add(v, family=parent.family if parent else uuid4().hex,
                            revision=parent.revision+1 if parent else 1,
                            statement=body.model_dump(exclude={"previous","hidden","solutions"}),
                            suite=[c.model_dump() for c in body.hidden], solutions=body.solutions,
                            verified={}, published=False, created=current_time())
        return self.finish("draft", key)

    def verify(self, key, language):
        require(self.staff)
        row = self.version(key)
        require(not row.published and language in row.solutions, 409, "Select a draft reference.")
        request = CodeRunRequest(language=language, source_code=row.solutions[language])
        version = runner.configured().get(language)
        samples = row.statement["samples"]
        cases = [Case(**c) for c in samples + row.suite]
        self.db.rollback()
        result = execute(request, cases, len(samples), "weighted", version)
        self.access()
        require(self.staff)
        row = self.version(key, True)
        require(not row.published, 409, "Already published.")
        verified = dict(row.verified)
        verified.pop(language, None)
        if result["passed_tests"] == len(cases):
            verified[language] = version
        self.bank.change(v, key, verified=verified)
        self.finish("verified" if language in verified else "verification_failed", key)
        return result

    def publish(self, key):
        require(self.staff)
        row = self.version(key, True)
        versions = runner.configured()
        require(not row.published and all(lang in versions and row.verified.get(lang) == versions[lang]
                for lang in row.solutions), 409, "Verify every reference against the configured runtimes first.")
        self.bank.change(v, key, published=True)
        return self.finish("published", key)

    def assign(self, key, body):
        require(self.staff and self.space)
        row = self.version(key, True)
        require(row.published, 409, "Publish before assigning.")
        require(any(runner.configured().get(lang) == version for lang,version in row.verified.items()),
                409, "No verified runtime available for this version.")
        if body.cohort_id:
            self.space.item(cohorts, body.cohort_id)
            targets = self.space.scope.rows(members, members.c.role == STUDENT, members.c.cohort_id == body.cohort_id)
        else:
            target = self.space.item(members, body.member_id)
            require(target.role == STUDENT, 422, "Choose a candidate.")
            targets = [target]
        require(targets, 422, "The cohort has no candidates.")
        count = self.bank.assign(key, targets)
        return dict(self.finish("assigned", key), added=count)

    def attempt(self, key, body):
        assignment = self.my_work(key)
        if self.space:
            found(assignment)
        row = self.version(key)
        require(row.published and body.language in row.solutions, 404, "Problem unavailable.")
        require(not assignment or not assignment.result, 409, "Final submission already recorded.")
        final = body.action == "submit"
        samples = row.statement["samples"]
        cases = [Case(**c) for c in samples + (row.suite if final else [])]
        version = row.verified[body.language]
        self.db.rollback()
        result = execute(body, cases, len(samples), row.statement["scoring"], version)
        self.access()
        if not self.space and final:
            self.version(key, True)
        assignment = self.my_work(key, True)
        if self.space:
            found(assignment)
        if not final:
            result.pop("score")
            return result
        require(not assignment or not assignment.result, 409, "A final submission was already saved.")
        result.update(language=body.language, source_code=body.source_code, version=version, submitted=current_time())
        if assignment:
            self.bank.change(w, assignment.id, result=result)
        else:
            self.bank.add(w, user_id=self.uid, version_id=key, assigned=current_time(), result=result)
        commit(self.db)
        return result
