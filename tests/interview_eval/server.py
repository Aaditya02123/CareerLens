from pathlib import Path
import os
import sys

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent / "artifacts"
out.mkdir(exist_ok=True)
sys.path.insert(0, str(root / "backend"))
os.environ.update(
                  LLM_PROVIDER="ollama", OLLAMA_BASE_URL="http://127.0.0.1:11549", OLLAMA_MODEL="qwen3.5:4b",
                  CORS_ALLOW_ORIGINS="http://127.0.0.1:5174", HF_HUB_OFFLINE="1",
                  JWT_SECRET="qa-only-local-synthetic-session-key-2026")
from dotenv import dotenv_values
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
db = make_url(dotenv_values(root / "backend" / ".env")["DATABASE_URL"])
assert db.host in ("localhost", "127.0.0.1") and db.drivername.startswith("postgres")
schema = "careerlens_interview_eval_20261212"
with create_engine(db).begin() as conn:
    conn.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS " + schema)
os.environ["DATABASE_URL"] = db.update_query_dict({"options": "-c search_path=" + schema}).render_as_string(hide_password=False)
if "--provider-outage" in sys.argv:
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread
    class OfflineProvider(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            self.send_error(503, "Simulated local provider outage")
        def log_message(self, *args):
            pass
    outage = ThreadingHTTPServer(("127.0.0.1", 0), OfflineProvider)
    Thread(target=outage.serve_forever, daemon=True).start()
    os.environ["OLLAMA_BASE_URL"] = f"http://127.0.0.1:{outage.server_port}"
from app.main import app
from app.core.database import Base, engine
from app.services import resume_service
import uvicorn

resume_service.STORAGE_DIRECTORY = out / "resumes"
Base.metadata.create_all(engine)
uvicorn.run(app, host="127.0.0.1", port=8196)
