"""Short-lived GitHub OAuth grants for one signed-in CareerLens account with optional shared encrypted storage."""
import base64
import hashlib
import os
import secrets
from threading import Lock
from time import monotonic
from urllib.parse import urlencode, urlsplit

import httpx
from app.services import github_grants as shared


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


def app_mode():
    return os.getenv("GITHUB_AUTH_MODE", "oauth") == "app"


def status():
    return {"oauth_configured": bool(settings()), "scopes": [] if app_mode() else ["read:user"],
            "github_app":app_mode()}


def shared_call(action,*args):
    try:
        return action(*args)
    except (shared.RedisError, ValueError):
        raise OAuthError("GitHub connection storage unavailable. Please retry.") from None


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
    if shared.enabled():
        if not shared_call(shared.rate,user_id):
            raise OAuthError("Too many requests. Retry in five minutes.")
        shared_call(shared.put,user_id,"state",state,verifier,300)
    else:
        _remember_pending(user_id,state,verifier)
    params = dict(client_id=config[0],redirect_uri=config[2],state=state,
                  code_challenge=challenge, code_challenge_method="S256")
    if not app_mode():
        params["scope"]="read:user"
    return {"authorize_url":"https://github.com/login/oauth/authorize?"+urlencode(params),"state":state}


def _remember_pending(user_id,state,verifier):
    with _lock:
        _prune()
        if len(_pending) >= 1024 or sum(row[0] == user_id for row in _pending.values()) >= 5:
            raise OAuthError("Too many pending requests. Retry in five minutes.")
        _pending[state] = (user_id, monotonic() + 300, verifier)



def exchange(user_id, state, code):
    config = settings()
    if shared.enabled():
        verifier=shared_call(shared.read,user_id,"state",state,True)
    else:
        with _lock:
            _prune()
            pending = _pending.get(state)
            verifier = _pending.pop(state)[2] if pending and pending[0]==user_id else None
    if not config or not verifier:
        raise OAuthError("Invalid or expired GitHub authorization.")
    try:
        with httpx.Client(timeout=10, follow_redirects=False, headers={"Accept": "application/json"}) as client:
            response = client.post("https://github.com/login/oauth/access_token", data={
                "client_id": config[0], "client_secret": config[1], "redirect_uri": config[2],
                "code": code, "code_verifier": verifier})
            response.raise_for_status()
            result = response.json()
            if result.get("scope", "") not in ({""} if app_mode() else {"read:user",""}):
                raise ValueError
            token = result["access_token"]
            profile = client.get("https://api.github.com/user", headers={"Authorization": "Bearer " + token})
            profile.raise_for_status()
            username = profile.json()["login"]
            if not isinstance(username, str) or not username:
                raise ValueError
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        raise OAuthError("GitHub authorization failed. Please reconnect.") from None

    return {"username":username, "connection":grant(user_id,token)}


def grant(user_id, token):
    handle = "oauth:" + secrets.token_urlsafe(32)
    if shared.enabled():
        shared_call(shared.put,user_id,"grant",handle,token,600)
        return handle
    with _lock:
        _prune()
        if len(_grants) >= 1024:
            raise OAuthError("Too many GitHub connections. Please retry later.")
        _grants[handle] = (user_id, monotonic() + 600, token)
    return handle


def resolve(user_id, value):
    if not value or value.startswith("github_pat_"):
        return value
    if not value.startswith("oauth:"):
        raise OAuthError("Use a selected-repository fine-grained token or connect GitHub.")
    if shared.enabled():
        token = shared_call(shared.read,user_id,"grant",value)
        if not token:
            raise OAuthError("GitHub connection expired. Please reconnect.")
        return token
    with _lock:
        _prune()
        grant = _grants.get(value)
        if not grant or grant[0] != user_id:
            raise OAuthError("GitHub connection expired. Please reconnect.")
        return grant[2]


def disconnect_all(user_id):
    """Forget local OAuth credentials after account-wide sign-out."""
    if shared.enabled():
        try:
            shared.clear(user_id)
        except shared.RedisError:
            pass  # TTL still applies. Never block account logout on provider storage.
    with _lock:
        for cache in (_pending, _grants):
            for key, entry in list(cache.items()):
                if entry[0] == user_id:
                    del cache[key]


def disconnect(user_id, handle):
    if shared.enabled():
        return shared_call(shared.clear,user_id,handle)
    with _lock:
        _prune()
        grant = _grants.get(handle)
        if grant and grant[0] == user_id:
            del _grants[handle]
