# AI routing and deployment

## Run without a local model

Deploy the FastAPI backend with its database and storage configured as described in [setup](../README.md). Set the following backend variables and supply GEMINI_API_KEY and GROQ_API_KEY through the host's secret manager. A single configured provider works, though a second provider improves resilience. Restart the backend after changes.

```dotenv
LLM_PROVIDER=gemini,groq
OLLAMA_ENABLED=false
AI_ROLES_PROVIDERS=groq,gemini
AI_PROJECT_DEFENCE_PROVIDERS=gemini,groq
AI_MAX_ATTEMPTS=3
AI_EVALUATION_TIMEOUT=75
AI_EVALUATION_REQUEST_TIMEOUT=30
AI_EVALUATION_MAX_TOKENS=1800
```

Review model access against the [Gemini catalog](https://ai.google.dev/gemini-api/docs/models) and [Groq catalog](https://console.groq.com/docs/models). Set GEMINI_MODEL and GEMINI_FAST_MODEL or their GROQ equivalents to override defaults. AI_PROJECT_DEFENCE_GEMINI_MODEL overrides Gemini just for code and project questions.

For an OpenAI-compatible service, set LLM_PROVIDER=openai_compatible, the complete HTTPS chat completions URL in LLM_API_URL, LLM_MODEL and the service's LLM_API_KEY. LLM_FAST_MODEL is optional. The secondary adapter uses the LLM_FALLBACK prefix. Disable JSON mode with LLM_JSON_MODE=false if necessary. Each hosted adapter supports this switch using its own prefix. Response validation still runs.

For local development use LLM_PROVIDER=ollama and OLLAMA_ENABLED=true. Install the selected models beforehand. INTERVIEW_OLLAMA_MODEL and INTERVIEW_ASSESSMENT_MODEL default to llama3.2:1b and llama3.2:3b respectively. Short local requests for roles, questions, follow-ups and project defence cap context at 4096 by default. AI_EVALUATION_OLLAMA_CONTEXT can reduce grading memory use at the cost of evidence capacity.

## Operations and evidence

Services assemble evidence and call `get_generation_provider(operation)`. The factory creates a request-scoped route. Change prompt versions alongside contracts in `backend/app/services/llm/policies.py`. Versions travel in the system instruction and operation logs.

| Operation | Tier | Default seconds | Input and purpose |
| --- | --- | ---: | --- |
| roles | fast | 18 | Resume skills and experience for search suggestions |
| job_fit | fast | 15 | Match results, job description and resume evidence for an explanation |
| skill_proof | fast | 20 | Supporting resume excerpts for skill summaries |
| roadmap | reasoning | 45 | Job and gaps for topics, project and practice questions |
| questions | fast | 90 | Role, skills and supplied scenarios for interview questions |
| project_defence | reasoning | 60 | Project claim or code excerpt and available identifier |
| follow_up | fast | 25 | Interview question and response for adaptive practice |
| evaluation | reasoning | 75 | Rubric, response, question and available reference evidence |
| exemplar | reasoning | 45 | Question context for reference answers and coaching |
| legacy_evaluation | reasoning | 45 | Earlier interview evaluation API |

Resume parsing, skill matching, gap calculation, main roadmap scheduling, repository inspection and score aggregation keep their existing local logic. Speech transcription has separate processing and privacy controls. Generated commentary can contain factual errors even when it satisfies a schema.

## Fallback and privacy

`auto` considers openai_compatible, gemini, groq, secondary and ollama in order. Explicit lists limit selection. AI_<OP>_PROVIDERS replaces the global order for that operation. Incomplete adapters are skipped. Use uppercase operation and adapter names for AI_<OP>_<PROVIDER>_MODEL. Budget controls include AI_<OP>_TIMEOUT, AI_<OP>_REQUEST_TIMEOUT and AI_<OP>_MAX_TOKENS.

A route shares its deadline across calls. Each completion allows up to AI_MAX_ATTEMPTS attempts (default 3, maximum 5). The router reserves time for alternatives and retries transient failures or invalid responses once after alternatives, within the budget. Structured output passes local JSON Schema validation before service-specific checks. A service can reject a schema-valid answer. A workflow can make multiple calls.

Hosted processing needs an authenticated session and external AI permission under Files & privacy. Paths that may include repository evidence also require repository permission. Review every configured destination because fallback can send the same evidence to another provider. Permission denial skips that destination without marking an outage. Saved interview answers can be retried after grading failures. Job search can still use manual queries and match evidence remains available independently of AI explanations.

## Verification and monitoring

Open Files & privacy or call `GET /me/ai-status` with a valid access token. This reads process-local observations without sending probes. Untested means no recorded request, ready means the last attempt succeeded, degraded means a failure and cooldown follows three consecutive failures for 30 seconds. Workers keep separate histories that reset on restart. A successful request clears failures. Status does not establish user permission, provider quota or future availability.

For a hosted smoke test, sign in with a test account and opt in. Use a synthetic resume and job. Generate roles and a practice interview, submit an answer and verify provider status and saved evaluation. In staging, select an unavailable primary model and a working secondary to verify fallback. Disable both and confirm the saved answer survives a failed grading attempt. Revoke consent and confirm hosted requests are blocked. Never use real candidate records as probes.
