"""Monthly customer credits, capacity limits and provider accounting."""
import hashlib
import json
import os
import re
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, datetime
from decimal import Decimal
from functools import wraps

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.repositories import usage as repo
from app.services.privacy_service import ConsentDenied, identity

job = ContextVar("usage_task", default=None)
TASK_METRICS = {"analysis": "analyses", "interview": "interviews", "discovery": "discoveries"}
DEFAULT = dict(analyses=30, interviews=10, repositories=50, speech_seconds=3600,
               executions=100, discoveries=60, storage_bytes=104857600, tokens=500000, rpm=30)


class Limited(HTTPException):
    def __init__(self, metric, retry=None):
        message = ("Too many expensive requests. Try again shortly." if retry else
                   f"Usage limit reached for {metric.replace('_', ' ')}. Review your account usage.")
        super().__init__(429, message, headers={"Retry-After": str(retry)} if retry else None)


class Rates(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    input: Decimal = Field(ge=0, le=100000)
    output: Decimal = Field(ge=0, le=100000)


def plans():
    configured = json.loads(os.getenv("USAGE_PLANS") or "{}")
    result = {"free": DEFAULT.copy()}
    for name, rules in configured.items():
        if (not re.fullmatch("[a-z][a-z0-9_-]{0,39}", name) or not isinstance(rules, dict)
                or set(rules) - DEFAULT.keys() or any(type(v) is not int or not 0 <= v <= 10**12
                                                     for v in rules.values())):
            raise RuntimeError("Invalid USAGE_PLANS configuration")
        result[name] = {**DEFAULT, **rules}
    return result


def period():
    return datetime.now(UTC).strftime("%Y-%m")


def admin(uid):
    from app.core.security import is_platform_admin
    return is_platform_admin(uid) or str(uid) in {x.strip() for x in os.getenv("USAGE_ADMIN_IDS", "").split(",")}


def limits(account):
    catalog = plans()
    return catalog.get(account.plan if account else "free", catalog["free"])


def rate_limit(uid, bind):
    now = int(time.time())
    with repo.transaction(bind) as db:
        account = repo.entitlement(db, uid)
        if account.minute != now // 60:
            account.minute, account.requests = now // 60, 0
        if account.requests >= limits(account)["rpm"]:
            raise Limited("requests", 60-now % 60)
        account.requests += 1


def reserve(db, uid, metric, units=1, task_id=None, operation=None, **extra):
    now, month = int(time.time()), period()
    account = repo.lock(db, uid)
    if task_id:
        previous = repo.held(db, task_id, metric, operation)
        if previous:
            return previous
    repo.expire(db, uid, now)
    totals = repo.totals(db, uid, month)
    used = sum(totals.get((metric, state), 0) for state in ("completed", "reserved"))
    available = limits(account)[metric] - used
    if units > available:
        raise Limited(metric)
    return repo.reserve(db, uid, month, now, metric, units, task_id=task_id, operation=operation,
                        cost_micros=unit_cost(metric, units) if task_id else None, **extra)


def validate_settings():
    plans()
    for rates in json.loads(os.getenv("AI_USD_PER_MILLION") or "{}").values():
        Rates.model_validate(rates)
    for metric in json.loads(os.getenv("USAGE_USD_PER_UNIT") or "{}"):
        if metric not in DEFAULT or metric in {"tokens", "rpm", "storage_bytes"}:
            raise RuntimeError("Unknown usage cost metric")
        unit_cost(metric, 1)


def check_storage(db, uid, size):
    from app.services.document_storage import transfer
    # The upload transaction holds the user's row lock until publication commits.
    for file in repo.unsized(db, uid):
        file.size_bytes = len(transfer(file.storage_backend, "read", file.stored_filename))
    db.flush()
    used, _ = repo.storage(db, uid)
    if used + size > limits(repo.lock(db, uid))["storage_bytes"]:
        raise Limited("storage_bytes")


def unit_cost(metric, units):
    raw = json.loads(os.getenv("USAGE_USD_PER_UNIT") or "{}").get(metric)
    if raw is None:
        return None
    rate = Decimal(str(raw))
    if not rate.is_finite() or not 0 <= rate <= 10000:
        raise RuntimeError("Invalid USAGE_USD_PER_UNIT rate")
    return round(rate * units * 1000000)


def charge(item):
    if item.metric != "tokens" or item.input_tokens is None or item.output_tokens is None:
        return None
    rates = json.loads(os.getenv("AI_USD_PER_MILLION") or "{}")
    raw = rates.get(f"{item.provider}/{item.model}")
    if raw is None:
        return None
    price = Rates.model_validate(raw)
    # USD per million tokens is numerically equal to micro-USD per token.
    return round(item.input_tokens * price.input + item.output_tokens * price.output)


@contextmanager
def meter(metric, units=1, operation=None, provider=None, model=None):
    principal = identity.get()
    if not principal or principal[2] is None:
        yield {}
        return
    uid, _, bind, _ = principal
    # Each external completion is real capacity, even when a model returns invalid JSON.
    task_id = job.get() if metric != "tokens" else None
    with repo.transaction(bind) as db:
        item = reserve(db, uid, metric, units, task_id, operation, provider=provider, model=model)
    outcome = {}
    success = denied = False
    try:
        yield outcome
        success = True
    except Exception as exc:
        denied = isinstance(exc, ConsentDenied) or isinstance(exc.__cause__, ConsentDenied)
        raise
    finally:
        if not (success and task_id):
            with repo.transaction(bind) as db:
                current = db.get(repo.Usage, item.id, with_for_update=True)
                if current and current.status == "reserved":
                    current.status = "completed" if success else "denied" if denied else "failed"
                    if metric == "tokens":
                        current.input_tokens = outcome.get("input")
                        current.output_tokens = outcome.get("output")
                        if None not in (current.input_tokens, current.output_tokens):
                            current.units = current.input_tokens + current.output_tokens
                        current.cost_micros = charge(current)
                    elif success:
                        current.units = outcome.get("units", current.units)
                        current.cost_micros = unit_cost(metric, current.units)
                    else:
                        current.cost_micros = None


def counted(metric):
    def decorate(func):
        @wraps(func)
        def call(*args, **kwargs):
            operation = None
            if metric == "repositories" and job.get():
                ref = kwargs["repo_ref"] if "repo_ref" in kwargs else args[1]
                operation = hashlib.sha256(ref.encode()).hexdigest()[:32]
            with meter(metric, operation=operation):
                return func(*args, **kwargs)
        return call
    return decorate


def provider_counts(input_count, output_count):
    def valid(n):
        return n if type(n) is int and 0 <= n <= 2147483647 else None
    return {"input": valid(input_count), "output": valid(output_count)}


def summary(db, uid):
    account = db.get(repo.Entitlement, uid)
    month = period()
    totals = repo.totals(db, uid, month)
    storage, missing = repo.storage(db, uid)
    return dict(period=month, plan=account.plan if account else "free", admin=admin(uid),
                missing_sizes=missing, metrics={
        name: dict(limit=limit, used=storage if name == "storage_bytes" else totals.get((name, "completed"), 0),
                   reserved=totals.get((name, "reserved"), 0))
        for name, limit in limits(account).items() if name != "rpm"
    })
