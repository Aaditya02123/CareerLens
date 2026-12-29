# Interview assessment setup

Run `alembic upgrade head` from the backend with the application PostgreSQL URL. Restart the API after setting backend environment variables.

## Local AI

Install the model with `ollama pull llama3.2:1b` and run Ollama. The live room uses `INTERVIEW_OLLAMA_MODEL` (default `llama3.2:1b`) independently of the general model setting. Start a fresh session to use new questions. Saved evaluations retain their original provider.

Python assembles the rubric, question IDs and evidence. Llama writes the question text, assesses each criterion, selects supporting evidence by sentence ID and supplies feedback and an example answer. Python validates and aggregates those ratings. Generation failures leave the answer pending for retry. No substitute grade is saved.

## Scores

Set `fit_threshold_strong` and `fit_threshold_neutral` when creating a blueprint or quick-start session. The lower threshold must be strictly below the upper one. The API returns `weighted_score_100` per answer, `score_100` per competency and `overall_score_100` plus `recommendation_tier` on the scorecard. A weighted 3.2 becomes 64.0 and Neutral at the default 70 and 50 thresholds. Equality qualifies. An empty scorecard has no tier. Treat partial results as provisional practice feedback.

## Self-hosted code tests

Each assessment uses a fixed question version. Enter standard input, expected output and positive points for 1 to 4 visible samples and 1 to 6 hidden cases. Add one reference program per selected language. Every program must pass the entire suite at its configured version before the officer approves publication. Cohort assignment captures current members. Assign again to include new members without resetting results.

Run samples before confirming the single final submission. Every test runs separately. Trailing whitespace is ignored. Weighted mode computes 100 times passed points divided by possible points. All-or-nothing mode requires every case. Both modes include samples. Only sample output and errors are visible. Use synthetic test data since the isolated program receives stdin. A transport failure leaves the final attempt available. Every suite consumes an execution operation.

A candidate can attach their final to a personal analyzed resume for three AI questions. Question generation receives the problem, constraints, language, a bounded source excerpt, counts and sample verdicts. Grading uses saved execution evidence. Hidden inputs, expected outputs and reference programs stay out of AI requests. The interview score measures explanation separately from execution correctness. Institution staff see assigned scores. Personal interview answers are private.

## Per-answer speech

Set backend `DEEPGRAM_API_KEY` and build the frontend with `VITE_INTERVIEW_ASR=deepgram` only after informing candidates and obtaining consent for audio processing. Keep the key server-side. Existing browser speech provides the live preview where supported. Voice submission uses the audio track alone. Manual text edits take precedence and use the text endpoint. Clear before recording a fresh take after an upload error.

The authenticated multipart endpoint `/interview-preparation/sessions/{id}/answers/audio` accepts `audio` (WebM, Ogg or MP4 up to 12 MiB), `question_id` and optional `notes`. Set an ingress body limit as well. Deepgram Nova-2 returns the transcript and [speaker labels](https://developers.deepgram.com/docs/diarization). The database stores words, timestamps and speaker numbers with the answer. The application does not retain raw audio. The proctor summary reports the largest inter-word gap and number of speaker labels. Neither establishes misconduct.

## Reading a project score

New interviews weight technical correctness at 30%, project consistency at 25%, depth at 15%, ownership at 10%, trade-offs at 10% and communication at 10%. Without code excerpts, the other five weights are divided by their sum of 75. For example, technical correctness then contributes up to 40 points.

The live grader sees the linked resume claim and up to four short excerpts from the question’s project. The example generator sees the evidence separately and labels proposed changes. A snapshot may lag recent commits, and a few snippets cannot prove performance metrics, deployment details or personal ownership. Review the cited sentences alongside the code. A small model can still misread proposals as claims or give inconsistent reasons.

## Live room checks and dictation

The room releases browser fullscreen on completion, disqualification, exit and unmount. A deliberate exit suppresses the fullscreen violation listener. Browser-level F11 is independent of the page.

The worker maps object boxes back into the face detector's coordinates. A phone needs four spatially consistent hits in eight samples from at least two views. A detection near the chin requires 85% confidence. This reduces false positives but can miss a partly hidden phone. For camera QA, compare a hand resting on the chin with a phone held upright and sideways. Remove it for eight samples before testing a new incident.

Browser dictation removes isolated hesitation sounds and punctuates final chunks. Optional Deepgram transcripts use smart formatting and the same filler policy while retaining original timing evidence. Typed responses and scratchpad code bypass speech cleanup. This is transcript formatting, with no generated claims or inferred answer content.

## Evidence and exemplar grading

The evaluator builds the example without the candidate answer. Llama rates the response against the question and rubric. A positive text score needs a cited sentence from the submission. Submitted code can provide separate evidence. Standalone refusals receive zero and no strengths. A short technical answer remains eligible for credit.

The same reference process applies to every skill. When a session starts, a bounded worker pool warms the official documentation URLs in the learning resource catalog. Question terms are matched locally to headings, related reference titles and same-origin links. No candidate answers or private search queries are sent to publishers. The server retains public page data for six hours and retries empty results after two minutes. Set INTERVIEW_DOCUMENTATION=0 to disable retrieval.

Warm results are used immediately. A cold evaluation waits at most 120 ms for pending index downloads. If the publisher blocks access, the document needs client-side rendering or no passage matches, the model receives only available context. The repository snapshot describes implementation, the resume contains claims, and documentation describes technology behavior. None of these count as evidence supplied by the candidate in their answer. The model can still make factual or scoring mistakes.

The comparison endpoint reuses a saved example with its strengths and improvement areas. Existing scores are immutable in this flow, so a historical session does not silently change when grading prompts change.

The assessment model defaults to llama3.2:3b (INTERVIEW_ASSESSMENT_MODEL). Question generation keeps INTERVIEW_OLLAMA_MODEL. When using local Ollama, the backend prepares the current example after a short delay, while the candidate is responding. INTERVIEW_PREPARE_EXAMPLES=0 disables this work. Reuse requires the same session, question, model and reference digest. Fast submissions can still require generation in the request.

A short independent model call checks the central claim against a concise solution together with matching code or official passages before rubric feedback. Where both are missing it uses the main point and proposed solution alone. Correct, partial and incorrect verdicts restrict technical correctness to 4–5, 1–3 and 0 respectively. An incorrect central claim limits other scores to 1. Unrelated replies receive no points. Submitted code uses the runner evidence instead of this text verdict. All labels and ranges apply across topics.
