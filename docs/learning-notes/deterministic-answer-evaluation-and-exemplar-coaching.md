# Learning Note: Deterministic Answer Evaluation & Exemplar STAR Coaching

## 1. Why LLM Evaluation Endpoints Need Deterministic Fallbacks

In production applications that rely on local LLM runtimes (such as Ollama on port 11434):
- The LLM service may be offline, slow under heavy load, out of GPU memory, or fail structured JSON schema validation.
- Without a fallback layer, calling `POST /interview-preparation/sessions/{id}/answers/{id}/evaluate` maps all provider exceptions to `503 Service Unavailable`, completely blocking candidates from viewing their scorecards or advancing their interview preparation.
- **Architecture Solution:**
  1. Wrap the provider call in defensive exception handling that distinguishes between injected test providers (`provider is not None`) and runtime requests (`provider is None`).
  2. Implement `build_deterministic_answer_evaluation` to score responses against configured rubric criteria (1–5 scale based on answer depth, vocabulary overlap, and STAR patterns), validate that all cited evidence excerpts are strict verbatim substrings of the candidate's answer, and persist complete, auditable evaluations to the database.

## 2. Closing the Feedback Loop: "The Better Answer You Could Have Given"

Advisory evaluations are significantly more impactful when accompanied by concrete contrast:
- Telling a candidate "Improve your trade-off analysis" is vague.
- Showing the candidate the exact **STAR Exemplar Answer** they could have given provides immediate clarity:
  - **Situation & Task:** Clear framing of the production challenge and scope.
  - **Action:** Specific technical design choices, concurrency patterns, and error boundaries.
  - **Result:** Quantifiable performance, availability, or throughput outcomes.
  - **Missing Nuances:** Concise callouts (e.g., "Include latency percentiles", "Explicitly contrast sync vs async handling").
- Presenting this directly inside `QuestionEvaluationCard.jsx` allows candidates to compare their submitted response side-by-side with an exemplar benchmark.
