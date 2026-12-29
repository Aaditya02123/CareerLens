"""Run against a disposable loopback staging site with a private verification inbox."""
import io
import os
import re
import secrets
import subprocess
import ssl
import time
from email import policy
from email.parser import BytesParser
from pathlib import Path

import httpx
from docx import Document

port = int(os.getenv("STAGING_PORT", "8443"))
if not 1 <= port <= 65535:
    raise ValueError("Invalid local staging port")
origin = f"https://localhost:{port}"
inbox = Path(os.environ["MAIL_DIRECTORY"])
tls = ssl.create_default_context(cafile=os.environ["STAGING_CA"])
client = httpx.Client(base_url=origin, verify=tls, timeout=20, trust_env=False,
                      headers={"Origin": origin})


def request(method, path, status=200, **kwargs):
    response = client.request(method, "/api" + path, **kwargs)
    if response.status_code != status:
        raise RuntimeError(f"{method} {path.split('/')[1]} returned {response.status_code} instead of {status}")
    return response


def wait_for(check):
    for _ in range(120):
        result = check()
        if result:
            return result
        time.sleep(1)
    raise TimeoutError("Staging operation did not complete")


def verification(address):
    if os.getenv("COMPOSE_SMOKE") == "1":
        subprocess.run(["docker", "compose", "--env-file", "deploy/.env.staging", "cp",
                        "worker:/srv/storage/mail/.", str(inbox)], check=True, capture_output=True)
    for path in inbox.glob("*.eml"):
        mail = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
        if mail["To"] == address:
            match = re.search(r"token=([\w-]+)", mail.get_content())
            if match:
                return match[1]


def journey():
    if not __debug__:
        raise RuntimeError("Run verification without Python optimization")
    site = client.get("/account")
    assert site.status_code == 200
    asset = re.search(r'src="(/assets/[^"]+\.js)"', site.text)[1]
    assert client.get(asset).status_code == 200
    request("GET", "/health")
    request("GET", "/ready")
    request("GET", "/me/usage", 401)
    print("HTTPS, SPA, API readiness and anonymous denial passed")
    address = secrets.token_hex(10) + "@example.org"
    password = secrets.token_hex(20)
    credentials = dict(email=address, password=password)
    request("POST", "/auth/register", 202, json=dict(name="Staging Test", **credentials))
    token = wait_for(lambda: verification(address))
    request("POST", "/auth/verify-email", json=dict(token=token, password=password))
    login = request("POST", "/auth/login", json=credentials)
    assert "secure" in login.headers["set-cookie"].lower()
    assert "httponly" in login.headers["set-cookie"].lower()
    auth = request("POST", "/auth/refresh", headers={"X-CareerLens": "refresh"}).json()
    client.headers["Authorization"] = "Bearer " + auth["access_token"]
    request("GET", "/admin/operations", 403)
    assert request("GET", "/auth/me").json()["email"] == address
    print("Queued verification mail, registration, login, refresh and admin denial passed")
    doc = Document()
    doc.add_paragraph("Technical Skills\nPython, SQL")
    source = io.BytesIO()
    doc.save(source)
    mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    upload = request("POST", "/resume", 200, files={"file": ("qa.docx", source.getvalue(), mime)}).json()
    job = request("POST", "/tasks", 202, json=dict(kind="analysis", filename=upload["stored_filename"])).json()
    def poll():
        item = request("GET", "/tasks/" + job["id"]).json()
        if item["state"] in {"failed", "cancelled"}:
            raise RuntimeError("Analysis task failed")
        return item.get("result")
    assert "Python" in str(wait_for(poll))
    assert "Python" in request("GET", "/profile").json()["skills"]
    assert request("GET", "/me/usage").json()["metrics"]["analyses"]["used"] == 1
    profile = request("GET", "/profile/evidence").json()
    assert profile["resume_id"] == upload["id"]
    changes = dict(resume_id=upload["id"], revision=profile["revision"], skills=["SQL"],
                   notes={"SQL": "Reviewed database queries"})
    updated = request("PATCH", "/profile/evidence", json=changes).json()
    assert updated["skills"] == ["SQL"] and "Python" in updated["original"]
    request("PATCH", "/profile/evidence", 409, json=changes)
    assert request("GET", "/profile").json()["skills"] == ["SQL"]
    print("Evidence review, stale edit rejection and synchronized profile passed")
    request("GET", "/me/ai-status")
    path = "/me/documents/" + str(upload["id"])
    assert request("GET", path).content == source.getvalue()
    request("DELETE", path, 204)
    assert request("GET", "/me/documents").json() == []
    print("Upload, queued analysis, profile, usage, provider status, private download and deletion passed")
    request("POST", "/auth/logout", 204)
    request("GET", "/auth/me", 401)
    client.headers.pop("Authorization")
    login = request("POST", "/auth/login", json=credentials).json()
    client.headers["Authorization"] = "Bearer " + login["access_token"]
    request("DELETE", "/auth/account", 204, json={"current_password": password})
    request("GET", "/auth/me", 401)
    print("Logout, login, account erasure and revocation passed")


if __name__ == "__main__":
    journey()
