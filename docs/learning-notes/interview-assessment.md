# Interview assessment setup

Run `alembic upgrade head` from the backend with the application PostgreSQL URL. Restart the API after setting backend environment variables.

## Local AI

Install the model with `ollama pull llama3.2:1b` and run Ollama. The live room uses `INTERVIEW_OLLAMA_MODEL` (default `llama3.2:1b`) independently of the general model setting. Start a fresh session to use new questions. Saved evaluations retain their original provider.

Python assembles the rubric, question IDs and evidence. Llama writes the question text, assesses each criterion, selects supporting evidence by sentence ID and supplies feedback and an example answer. Python validates and aggregates those ratings. Generation failures leave the answer pending for retry. No substitute grade is saved.

## Scores

Set `fit_threshold_strong` and `fit_threshold_neutral` when creating a blueprint or quick-start session. The lower threshold must be strictly below the upper one. The API returns `weighted_score_100` per answer, `score_100` per competency and `overall_score_100` plus `recommendation_tier` on the scorecard. A weighted 3.2 becomes 64.0 and Neutral at the default 70 and 50 thresholds. Equality qualifies. An empty scorecard has no tier. Treat partial results as provisional practice feedback.

## Self-hosted code tests

Follow the [Piston installation guide](https://github.com/engineer-man/piston#installation) on a dedicated, isolated Linux runner with cgroup v2. The optional `docker compose -f backend/compose.piston.yaml up -d` configuration requires a privileged container. Keep it away from application secrets, block outbound access for submitted jobs, restrict API access to the backend and install the desired language packages with Piston’s CLI. Check `GET /api/v2/runtimes` before enabling the feature.

For a local runner or a private tunnel, set the following backend values. Replace 42 with the actual blueprint question ID.

```dotenv
PISTON_URL=http://127.0.0.1:2000
INTERVIEW_CODE_TESTS='{"42":[{"stdin":"3","expected":"6"},{"stdin":"5","expected":"10"}]}'
```

After saving an answer and before requesting evaluation, POST authenticated JSON to `/interview-preparation/sessions/{id}/answers/{answer_id}/run-code`.

```json
{"language":"python","source_code":"print(int(input()) * 2)"}
```

The service runs 1–10 cases in isolation and ignores trailing whitespace when comparing output. Use non-sensitive test data because programs can echo stdin. The latest run supplies measured correctness and source for complexity and clarity feedback. There is no automatic scratchpad execution. Apply request quotas and concurrency limits at deployment.

## Per-answer speech

Set backend `DEEPGRAM_API_KEY` and build the frontend with `VITE_INTERVIEW_ASR=deepgram` only after informing candidates and obtaining consent for audio processing. Keep the key server-side. Existing browser speech provides the live preview where supported. Voice submission uses the audio track alone. Manual text edits take precedence and use the text endpoint. Clear before recording a fresh take after an upload error.

The authenticated multipart endpoint `/interview-preparation/sessions/{id}/answers/audio` accepts `audio` (WebM, Ogg or MP4 up to 12 MiB), `question_id` and optional `notes`. Set an ingress body limit as well. Deepgram Nova-2 returns the transcript and [speaker labels](https://developers.deepgram.com/docs/diarization). The database stores words, timestamps and speaker numbers with the answer. The application does not retain raw audio. The proctor summary reports the largest inter-word gap and number of speaker labels. Neither establishes misconduct.

## Reading a project score

New interviews weight technical correctness at 30%, project consistency at 25%, depth at 15%, ownership at 10%, trade-offs at 10% and communication at 10%. Without code excerpts, the other five weights are divided by their sum of 75. For example, technical correctness then contributes up to 40 points.

The live grader sees the linked resume claim and up to four short excerpts from the question’s project. The example generator sees the evidence separately and labels proposed changes. A snapshot may lag recent commits, and a few snippets cannot prove performance metrics, deployment details or personal ownership. Review the cited sentences alongside the code. A small model can still misread proposals as claims or give inconsistent reasons.
