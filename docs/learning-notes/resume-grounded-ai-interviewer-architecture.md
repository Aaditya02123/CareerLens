# Resume-Grounded AI Interviewer Architecture & Modern UI Studio

## 1. Problem Context & User Need

In a modern career intelligence platform, generic interview question sets (e.g. "What is an abstract class?") fail to prepare candidates for modern engineering screenings. Top-tier engineering interviews conduct **deep-dive cross-examinations** of a candidate's actual resume claims:
- How was the architecture of their flagship project (e.g. NagarSetu) structured?
- What trade-offs were made when selecting their primary frameworks (e.g. FastAPI, PostgreSQL, React, PyTorch)?
- How did they handle real-world failures, incidents, and scalability bottlenecks?

Previously, the CareerLens interview module required users to type an arbitrary numeric Session ID. If no session was prepared, the candidate had no intuitive way to test themselves on the resume they just uploaded in the "Resume" section. Furthermore, if the local LLM server (Ollama) was offline, blueprint creation threw a 503 error.

## 2. Architectural Design

```mermaid
flowchart TD
    subgraph Frontend["Modern Candidate Interview Studio"]
        ResumeSec["Resume Section\n(Uploaded Resumes)"] --> SelectResume["1. Select Uploaded Resume"]
        SelectResume --> Preview["Resume Intelligence Snapshot\n(Projects, Skills, Experience)"]
        Preview --> Config["Target Role & Question Count"]
        Config --> StartCTA["'Start Grounded AI Interview'"]
        StartCTA --> HwCheck["Hardware Pre-Check"]
        HwCheck --> LiveRoom["Live AI Interview Room"]
    end

    subgraph Backend["FastAPI & PostgreSQL Monolith"]
        StartCTA --> API["POST /interview-preparation/resumes/{id}/quick-start"]
        API --> BlueprintService["Interview Blueprint Service"]
        BlueprintService --> LLMCheck{"Ollama Online?"}
        LLMCheck -- Yes --> Ollama["Ollama LLM Provider"]
        LLMCheck -- No / Timeout --> Fallback["build_deterministic_interview_blueprint_payload()"]
        Fallback --> Validate["_validate_grounding()\n(Strict substring & weight checks)"]
        Ollama --> Validate
        Validate --> ExecSession["Create & Start InterviewExecutionSession"]
        ExecSession --> SessionResponse["Return Session with Questions &\nsupporting_resume_evidence"]
    end

    SessionResponse --> LiveRoom
```

## 3. Strict Grounding Invariants

To avoid hallucination and ensure authentic cross-examination, each generated question must satisfy strict invariants enforced by `_validate_grounding`:
1. **Supporting Resume Evidence Substring**:
   If a question specifies `supporting_resume_evidence`, that string must be an exact case-insensitive substring of the candidate's verified `StructuredResume` or `CategorizedSkillResult`.
   - *Example Evidence*: `"NagarSetu — AI-Powered Civic Issue Reporting System | FastAPI, React, PostgreSQL, PyTorch"`
   - *Resulting Question*: `"In your resume, you highlighted your project work on 'NagarSetu'. Walk me through the high-level architecture. What primary architectural decisions did you make, and how did you ensure data consistency and reliability?"*
2. **Competency and Rubric Weight Normalization**:
   Sum of competency weights must equal exactly 100%. Sum of rubric criteria weights must equal exactly 100%.
3. **Execution Time Budgeting**:
   Estimated question duration sum cannot exceed the configured interview duration (`config.duration_minutes * 60`).

## 4. Modern UI/UX Highlights

1. **Resume Selection & Grounding Preview**:
   - Fetches all user resumes from `GET /users/{user_id}/resumes`.
   - Automatically pre-selects the latest uploaded resume.
   - Live chips displaying identified projects and core skills.
2. **One-Click Grounded Launch**:
   - Dynamically provisions the blueprint and session without requiring the candidate to know internal session IDs.
3. **Recent Practice History**:
   - Lists previous interview sessions for the active resume, allowing instant resumption or scorecard review.
4. **Cinematic Live Interview Room**:
   - Multi-ring reactive AI persona orb reflecting speech states.
   - Dedicated `[Resume Grounding Evidence]` callout pill under each question.
   - Real-time speech-to-text transcript box with manual edit capability.
   - Scratchpad/code drawer and STAR method reminder.
