"""Allowlisted JSON diagnostics. Monitoring failures never change domain outcomes."""
import json
import logging
import os
import socket
import time
from datetime import UTC, datetime
from functools import lru_cache
from uuid import uuid4

import redis
from starlette.concurrency import run_in_threadpool

logger = logging.getLogger("careerlens.events")
EVENTS = "careerlens:errors"
WORKERS = "careerlens:workers"


@lru_cache(maxsize=1)
def store():
    return redis.Redis.from_url(os.environ["REDIS_URL"], socket_timeout=.5,
                                socket_connect_timeout=.5, decode_responses=True,
                                retry=redis.retry.Retry(redis.backoff.NoBackoff(), 0))


def record(event, **fields):
    payload = dict(at=datetime.now(UTC).isoformat(), event=event, **fields)
    logger.info(json.dumps(payload, separators=(",", ":")))
    if not os.getenv("REDIS_URL"):
        return
    try:
        with store().pipeline() as pipe:
            pipe.lpush(EVENTS, json.dumps(payload)).ltrim(EVENTS, 0, 99).expire(EVENTS, 86400).execute()
    except (redis.RedisError, OSError, ValueError):
        pass


def heartbeat(seconds=30):
    if not os.getenv("REDIS_URL"):
        return
    try:
        now = int(time.time())
        with store().pipeline() as pipe:
            pipe.zremrangebyscore(WORKERS, 0, now)
            pipe.zadd(WORKERS, {f"{socket.gethostname()}:{os.getpid()}": now + seconds})
            pipe.expire(WORKERS, 600).execute()
    except (redis.RedisError, OSError, ValueError):
        pass


def snapshot():
    if os.getenv("REDIS_URL"):
        try:
            db = store()
            count = db.zcount(WORKERS, int(time.time()) + 1, "+inf")
            return {"monitor": "online", "workers": count,
                    "errors": [json.loads(item) for item in db.lrange(EVENTS, 0, 49)]}
        except (redis.RedisError, OSError, ValueError):
            pass
    return {"monitor": "unavailable", "workers": None, "errors": []}


class SafeJSON(logging.Formatter):
    def format(self, rec):
        data = dict(at=datetime.now(UTC).isoformat(), service=os.getenv("SERVICE_NAME", "api"),
                    level=rec.levelname, source=rec.name)
        if rec.name in {"careerlens.events", "app.llm"}:
            try:
                event = json.loads(rec.getMessage())
                for key in ("event", "method", "route", "status", "duration_ms", "request_id",
                            "operation", "attempt", "exception", "failure_category", "provider_wait_ms",
                            "provider_name", "success", "correlation_id"):
                    if key in event:
                        data[key] = event[key]
            except (TypeError, ValueError):
                pass
        if rec.exc_info:
            data["exception"] = rec.exc_info[0].__name__
        return json.dumps(data, separators=(",", ":"))


def configure():
    if os.getenv("LOG_FORMAT") != "json":
        return
    handler = logging.StreamHandler()
    handler.setFormatter(SafeJSON())
    logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
    for name in ("uvicorn", "uvicorn.access", "uvicorn.error", "app.llm"):
        log = logging.getLogger(name)
        log.handlers.clear()
        log.propagate = True


class RequestLog:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        start, request_id, status, exception = time.monotonic(), uuid4().hex, 500, None

        async def respond(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message["headers"].append((b"x-request-id", request_id.encode()))
            await send(message)
        try:
            await self.app(scope, receive, respond)
        except Exception as exc:
            exception = type(exc).__name__
            raise
        finally:
            data = dict(request_id=request_id, method=scope["method"], status=status,
                        route=getattr(scope.get("route"), "path", "unmatched"),
                        duration_ms=round((time.monotonic()-start)*1000), exception=exception)
            if status >= 500 or exception:
                await run_in_threadpool(record, "http_error", **data)
            elif data["route"] not in {"/health", "/ready"}:
                logger.info(json.dumps(dict(event="http", **data)))
