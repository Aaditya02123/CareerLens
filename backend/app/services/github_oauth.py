"""Short-lived GitHub OAuth grants for one signed-in CareerLens account per worker."""
import base64
import hashlib
import os
import secrets
from threading import Lock
from time import monotonic
from urllib.parse import urlencode, urlsplit

import httpx


class OAuthError(ValueError):
    pass


_lock = Lock()
_pending = {}
_grants = {}


def settings():
    client, secret, callback = (os.getenv(key, "").strip() for key in
                                ("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GITHUB_REDIRECT_URI"))
    url = urlsplit(callback)
    secure = url.scheme == "https" or (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"})
    if not (secure and url.hostname and not url.username and not url.query and not url.fragment
            and url.path == "/github-callback.html" and client and secret):
        return None
    return client, secret, callback


def status():
    return {"oauth_configured": bool(settings()), "scopes": ["read:user"]}


def _prune():
    for cache in (_pending, _grants):
        for key, (_, expires, _) in list(cache.items()):
            if expires <= monotonic():
                del cache[key]


def authorize(user_id, redirect_uri):
    config = settings()
    if not config or redirect_uri != config[2]:
        raise OAuthError("GitHub callback is not configured for this website.")
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    with _lock:
        _prune()
        if len(_pending) >= 1024 or sum(row[0] == user_id for row in _pending.values()) >= 5:
            raise OAuthError("Too many pending requests. Retry in five minutes.")
        _pending[state] = (user_id, monotonic() + 300, verifier)
    query = urlencode(dict(client_id=config[0], redirect_uri=config[2], scope="read:user",
                           state=state, code_challenge=challenge, code_challenge_method="S256"))
    return {"authorize_url": "https://github.com/login/oauth/authorize?" + query, "state": state}


def exchange(user_id, state, code):
    config = settings()
    with _lock:
        _prune()
        pending = _pending.get(state)
        if not config or not pending or pending[0] != user_id:
            raise OAuthError("Invalid or expired GitHub authorization.")
        del _pending[state]
    try:
        with httpx.Client(timeout=10, follow_redirects=False, headers={"Accept": "application/json"}) as client:
            response = client.post("https://github.com/login/oauth/access_token", data={
                "client_id": config[0], "client_secret": config[1], "redirect_uri": config[2],
                "code": code, "code_verifier": pending[2]})
            response.raise_for_status()
            result = response.json()
            if result.get("scope", "") not in {"read:user", ""}:
                raise ValueError
            token = result["access_token"]
            profile = client.get("https://api.github.com/user", headers={"Authorization": "Bearer " + token})
            profile.raise_for_status()
            username = profile.json()["login"]
            if not isinstance(username, str) or not username:
                raise ValueError
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        raise OAuthError("GitHub authorization failed. Please reconnect.") from None

    handle = "oauth:" + secrets.token_urlsafe(32)
    with _lock:
        _prune()
        if len(_grants) >= 1024:
            raise OAuthError("Too many GitHub connections. Please retry later.")
        _grants[handle] = (user_id, monotonic() + 600, token)
    return {"username": username, "connection": handle}


def resolve(user_id, value):
    if not value or not value.startswith("oauth:"):
        return value
    with _lock:
        _prune()
        grant = _grants.get(value)
        if not grant or grant[0] != user_id:
            raise OAuthError("GitHub connection expired. Please reconnect.")
        return grant[2]


def disconnect_all(user_id):
    """Forget local OAuth credentials after account-wide sign-out."""
    with _lock:
        for cache in (_pending, _grants):
            for key, entry in list(cache.items()):
                if entry[0] == user_id:
                    del cache[key]


def disconnect(user_id, handle):
    with _lock:
        _prune()
        grant = _grants.get(handle)
        if grant and grant[0] == user_id:
            del _grants[handle]
