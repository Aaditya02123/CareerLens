"""Plan evidence and retrieve same-snapshot references. Only the AI writes questions."""
import re
from app.services.repository_index import outline

ANGLES = (
    ("Implementation", ("API","algorithm","iteration"), "Trace one input through the implementation and explain the result."),
    ("Architecture", ("database","integration"), "Explain a module boundary and why you chose this technology over an alternative."),
    ("Security", ("authentication","API"), "How would you reject an unauthorized request or invalid input and test that protection?"),
    ("Scalability", ("database","iteration","integration","algorithm","possible recursion"), "Identify a potential bottleneck, how to measure it and one trade-off."),
    ("Contribution", ("tests","error handling"), "Ask which part you personally changed, how you tested it and what others contributed."),
    ("Reliability", ("error handling","tests"), "Discuss a failure path and an observable test for it."),
)


def reference(repo, row):
    return dict(repo=repo["repo_full_name"],commit_sha=repo["commit_sha"],symbol=row["symbol"],
                file_path=row["file"],start_line=row["start"],end_line=row["end"],
                language="structure",structural=True,code=outline(row),
                focus_hint="Static structure from the selected commit. Possible links need confirmation.")


def plan(dossiers, count):
    used=set()
    snapshots=[d.model_dump(mode="json") for d in dossiers]
    for i in range(count):
        repo=snapshots[i%len(snapshots)]
        angle,topics,task=ANGLES[i%len(ANGLES)]
        def score(r):
            key=(repo["repo_full_name"],r["file"],r["start"])
            return (key not in used, len(set(topics).intersection(r["topics"])),
                    ("tests" in r["topics"]) == ("tests" in topics),
                    bool(r["possible_links"]), bool(r["calls"]),r["kind"]!="class")
        row=max(repo["evidence_index"]["symbols"], key=score)
        used.add((repo["repo_full_name"],row["file"],row["start"]))
        code=reference(repo,row)
        code["focus_hint"]=task
        yield repo["repo_full_name"], code, angle, f"{row['symbol']} in {row['file']}. {task}"


def related(snapshot, question, answer):
    parent=getattr(question,"code_context",None) or {}
    for repo in (snapshot or {}).get("dossiers",[]):
        if repo.get("repo_full_name")!=parent.get("repo") or repo.get("commit_sha")!=parent.get("commit_sha"):
            continue
        text=answer.casefold()
        words=set(re.findall(r"[a-z0-9_]{3,}", text))
        def score(r):
            symbol=r["symbol"].casefold()
            auth="authentication" in r["topics"] and re.search(r"auth|jwt|login|session|token|password",text)
            terms = " ".join([symbol, *r["topics"], *r["calls"]])
            overlap=words.intersection(re.findall(r"[a-z0-9_]{3,}",terms.casefold()))
            return (10 if auth else 0) + (6 if symbol in words else 0) + len(overlap)
        row=max(repo.get("evidence_index",{}).get("symbols",[]),key=score,default=None)
        if row and score(row)>0:
            return reference(repo,row)
    return parent or None
