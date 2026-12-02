# GitHub Repository Dossiers & Free Multi-Provider LLM Routing

## 1. Multi-Provider Free LLM Router
CareerLens routes generative tasks (`blueprint`, `evaluation`, `adaptive_decision`, `model_answer`, `job_explanation`) through `LLMGenerationProvider`:

- **Primary / Secondary Cloud Free Tiers:** `OpenAICompatibleGenerationProvider` (stdlib `urllib.request`) connects to official OpenAI-compatible endpoints such as **Google AI Studio Free Tier** (`GEMINI_API_KEY`) and **Groq Free Tier** (`GROQ_API_KEY`) with `reasoning` vs `fast` model selection.
- **Failover Chain:** `FallbackChainGenerationProvider` catches `429` rate limits, HTTP failures, and timeouts, automatically failing over to the next configured cloud endpoint, then local `OllamaGenerationProvider`, and finally to deterministic rubric/template fallbacks.

## 2. Static Read-Only GitHub Repository Inspection
Instead of running `git clone` or executing candidate code:
1. **SSRF & Host Allowlisting:** `parse_github_repo_identifier` strictly validates `owner/repo` pairs and restricts HTTP calls to `https://api.github.com`.
2. **Commit-SHA Caching:** Dossiers are cached in `github_repo_dossiers` keyed by `(repo_full_name, commit_sha)`.
3. **Secret Redaction & Isolation:** `.env*`, `.pem`, `.key`, binaries, and lockfiles are skipped; tokens/passwords/connection strings are redacted (`[REDACTED_*]`); README excerpts are neutralized and isolated inside `<untrusted_repo_data>` tags.
4. **Authenticity Signals:** Detects bulk initial-commit dumps vs incremental development, missing test suites, missing error handling, and compares claimed resume skills against frameworks actually used in code.
5. **Adaptive Escalation & Roadmap Loop:** `LiveInterviewRoom.jsx` renders 20-line read-only code snippets alongside questions, injects live follow-up escalations from `adaptive_interview_service.py`, and syncs weak areas plus missing repo practices directly into `LearningRoadmap`.
