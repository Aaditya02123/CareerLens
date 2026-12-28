import csv
import io
from collections import Counter

from app.models.organization import cohorts, drives, members
from app.repositories import placement as repo, campus
from app.repositories.auth_repository import current_time
from app.services.organizations import ADMIN, OFFICER, MENTOR, STUDENT, require, found


def assign(w, candidate, mentor):
    w.allow(ADMIN, OFFICER)
    require(w.item(members, candidate).role == STUDENT)
    if mentor:
        require(w.item(members, mentor).role == MENTOR)
    repo.assign(w.scope, candidate, mentor)
    return w.finish(f"mentor.assigned.{mentor}" if mentor else "mentor.removed", candidate)


def preferences(w, data):
    w.allow(STUDENT)
    values = data.model_dump(exclude_unset=True)
    require(values and None not in values.values(), 422, "Choose a preference.")
    w.scope.change(members, w.me.id, **values)
    return w.finish("progress.preferences", w.me.id)


def records(w, student=None):
    w.allow(ADMIN, OFFICER, MENTOR)
    s = w.scope
    reviewer = w.me.id if w.me.role == MENTOR else None
    people = repo.students(s, reviewer, student)
    if student:
        found(people)
    rows = {p.id: dict(**p, assessments=[], learning=[], completed=0, submitted=0, assigned=0,
                       reviewed=0, activities=0, analyzed=None, interviews=None, gaps=set()) for p in people}
    if not rows:
        return []
    analyzed, interviews, learning = repo.activity(s, list(rows))
    for row in rows.values():
        if row["share_progress"]:
            row.update(analyzed=row["id"] in analyzed, interviews=interviews.get(row["id"], 0))
    for mid, skill, status, gap in learning:
        row = rows[mid]
        row["activities"] += 1
        row["completed"] += int(status == "completed")
        if status != "completed" and gap in {"missing", "partial", "partially_matched", "weak"}:
            row["gaps"].add(skill)
        if student:
            row["learning"].append(dict(skill=skill, progress=status, gap=gap))
    for item in repo.assessment_rows(s, list(rows), reviewer, student):
        row = rows[item.candidate_id]
        row["assigned"] += 1
        row["submitted"] += int(item.submitted)
        row["reviewed"] += int(item.reviewed)
        if student:
            row["assessments"].append(dict(item))
    for row in rows.values():
        row["gaps"] = sorted(row["gaps"])
        row["progress"] = round(100*row["completed"]/row["activities"]) if row["activities"] else None
    return list(rows.values())


def dashboard(w, filters, report=False):
    s = w.scope
    groups = {g.id: g for g in s.rows(cohorts)}
    rows = records(w)
    for key in ("department_id", "batch", "semester", "branch", "cohort_id"):
        value = getattr(filters, key)
        if value:
            rows = [r for r in rows if (r["cohort_id"] if key == "cohort_id" else
                    groups.get(r["cohort_id"], {}).get(key)) == value]
    if filters.search:
        rows = [r for r in rows if filters.search.casefold() in r["name"].casefold()
                or filters.search == str(r["id"])]
    if filters.support:
        rows = [r for r in rows if r["support_requested"]]
    key = filters.sort
    rows.sort(key=lambda r: r[key].casefold() if key == "name" else r[key] if r[key] is not None else -1,
              reverse=filters.desc)
    if report:
        return export(rows, groups)
    gaps = Counter(skill for r in rows for skill in r["gaps"])
    counts = {key: sum(bool(r[key]) for r in rows) for key in
              ("share_progress", "analyzed", "interviews", "support_requested")}
    for key in ("submitted", "assigned", "reviewed", "completed", "activities"):
        counts[key] = sum(r[key] for r in rows)
    visible = {r["cohort_id"] for r in rows}
    published = s.rows(drives)
    filtered = any([filters.search, filters.support, filters.department_id, filters.batch,
                    filters.semester, filters.branch, filters.cohort_id, w.me.role == MENTOR])
    counts["drives"] = sum(not filtered or d.cohort_id in visible for d in published)
    counts["drives"] += campus.active_count(s, current_time(), visible if filtered else None)
    start = (filters.page-1)*filters.size
    return dict(total=len(rows), counts=counts, gaps=gaps.most_common(10), rows=rows[start:start+filters.size])


def export(rows, groups):
    out = io.StringIO()
    writer = csv.writer(out, quoting=csv.QUOTE_ALL)
    writer.writerow(["Membership", "Student", "Cohort", "Batch", "Semester", "Branch", "Mentor ID",
                     "Support requested", "Analyzed", "Interviews", "Tasks completed", "Tasks total",
                     "Assigned", "Submitted", "Reviewed", "Open gaps"])
    for r in rows:
        group = groups.get(r["cohort_id"], {})
        values = [r["id"], r["name"], *(group.get(k) for k in ("name", "batch", "semester", "branch")),
                  r["mentor_id"], r["support_requested"], r["analyzed"], r["interviews"],
                  r["completed"] if r["share_progress"] else None, r["activities"] if r["share_progress"] else None,
                  r["assigned"], r["submitted"], r["reviewed"], ", ".join(r["gaps"])]
        writer.writerow(["'"+v if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@"))
                         else v for v in values])
    return out.getvalue()
