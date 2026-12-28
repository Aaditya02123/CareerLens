"""Review a bounded CSV, then atomically issue only the exact approved invitations."""
import csv
import hashlib
import io
import json

import jwt
from fastapi import HTTPException
from pydantic import EmailStr, TypeAdapter, ValidationError

from app.core.security import _jwt_secret
from app.models.organization import invitations, cohorts
from app.repositories import placement, tasks
from app.repositories.auth_repository import current_time
from app.services import task_queue
from app.services.organizations import ADMIN, OFFICER, require

email_type = TypeAdapter(EmailStr)


def preview(w, data):
    w.allow(ADMIN, OFFICER)
    s = w.scope
    known, pending = placement.known_addresses(s)
    groups = {g.id for g in s.rows(cohorts)}
    seen, rows = set(), []
    try:
        reader = csv.reader(io.StringIO(data.csv_text.lstrip("\ufeff"), newline=""), strict=True)
        header = [k.strip().lower() for k in next(reader, [])]
        require("email" in header and len(set(header)) == len(header)
                and set(header) <= {"name", "email", "cohort_id"}, 422,
                "Use an email header with optional name and cohort_id columns.")
        for line, fields in enumerate(reader, 2):
            if not fields:
                continue
            require(len(rows) < 500, 422, "Import at most 500 records at a time.")
            item = dict(zip(header, [v.strip() for v in fields]))
            email = item.get("email", "").lower()
            name = item.get("name", "")
            raw = item.get("cohort_id", "")
            group = int(raw) if raw.isascii() and raw.isdecimal() and len(raw) <= 10 else None
            status = "Ready"
            try:
                if email_type.validate_python(email).lower() != email:
                    raise ValueError
            except (ValidationError, ValueError):
                status = "Invalid email"
            if len(fields) != len(header) or len(name) > 255 or not all(v.isprintable() for v in fields):
                status = "Invalid row"
            elif raw and group not in groups:
                status = "Unknown cohort"
            elif email in seen:
                status = "Duplicate"
            elif email in known:
                status = "Enrolled"
            elif email in pending:
                status = "Pending"
            if status == "Ready":
                seen.add(email)
            rows.append(dict(line=line, name=name[:255], email=email[:320], cohort_id=group, status=status))
    except csv.Error:
        raise HTTPException(422, "Malformed CSV. Check quoting and field sizes.") from None
    require(rows, 422, "The file contains no records.")
    digest = hashlib.sha256(json.dumps([data.csv_text, rows]).encode()).hexdigest()
    claims = dict(purpose="enrollment", member=w.me.id, organization=s.id, digest=digest)
    if not data.confirmation:
        return dict(rows=rows, confirmation=jwt.encode(dict(**claims, exp=current_time()+900), _jwt_secret()))
    try:
        signed = jwt.decode(data.confirmation, _jwt_secret(), algorithms=["HS256"], options={"require":["exp"]})
    except jwt.InvalidTokenError:
        signed = {}
    require(all(signed.get(k) == v for k, v in claims.items()), 409, "Preview expired or changed. Review the file again.")
    require(seen, 422, "No eligible records.")
    s.remove(invitations, invitations.c.expires <= current_time())
    for row in rows:
        if row["status"] != "Ready":
            continue
        key = s.add(invitations, inviter_id=w.me.id, role="candidate", email=row["email"],
                    cohort_id=row["cohort_id"], expires=current_time()+604800)
        if task_queue.enabled():
            tasks.add(w.db, w.user.id, "email", task_queue.seal(dict(
                purpose="organization", organization_id=s.id, invitation_id=key)))
        s.log(w.user.id, "invitation.created.candidate", key)
    w.finish("enrollment.imported", len(seen))
    return dict(invited=len(seen), queued=task_queue.enabled())
