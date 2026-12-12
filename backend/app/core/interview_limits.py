"""Per-process admission control for expensive interview generations."""

from collections import deque
from threading import Lock
from time import monotonic

from fastapi import Depends, HTTPException

from app.core.security import get_current_user
from app.models.user import User

_WINDOW = 60
_LIMIT = 60
_requests: dict[int, deque[float]] = {}
_lock = Lock()


def limit_interview_generation(user: User = Depends(get_current_user)) -> None:
    with _lock:
        now = monotonic()
        for key in list(_requests):
            if _requests[key][-1] <= now - _WINDOW:
                del _requests[key]
        recent = _requests.setdefault(user.id, deque())
        while recent and recent[0] <= now - _WINDOW:
            recent.popleft()
        if len(recent) >= _LIMIT:
            raise HTTPException(
                status_code=429,
                detail="Too many interview requests. Please retry shortly.",
                headers={"Retry-After": str(int(recent[0] + _WINDOW - now) + 1)},
            )
        recent.append(now)
