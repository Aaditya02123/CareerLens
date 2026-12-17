# Live jobs

Install backend/requirements.txt in the backend environment and run `python -m alembic upgrade head` from backend. For the default local generator run `ollama pull llama3.2:3b`. Set JOB_DISCOVERY_MODEL=router only if you want the configured fast provider to process résumé sections and job data. Set ADZUNA_APP_ID and ADZUNA_APP_KEY in backend/.env to enable the fallback. ENABLE_JOBSPY, ENABLE_UNSTOP and ENABLE_ADZUNA can each be set to false. Restart the API after configuration changes.

From Jobs, choose Suggest roles or enter up to five comma-separated titles. Click a role to edit it. All platforms uses JobSpy and the first term for Unstop. The Unstop request has a 30-second per-process cooldown. Results are cached for eight hours. Source outages, truncated descriptions and absent salary or work mode data can reduce coverage. An explicit work mode excludes unknowns. Never include private data in search terms. The job catalog is shared.

The top 20 results use the existing hybrid score. Ready now starts at 75%, stretch at 55%. The time label is a planning heuristic. Hours estimate study time for uncovered requirements with catalog entries. Impact counts threshold crossings after adding the two most frequent gaps among non-ready results while holding semantic similarity fixed. This estimates a score change, not a hiring outcome.

Open a comparison to check résumé quotes and related evidence. Partial evidence uses cosine similarity above 0.60 or explicit related tools and needs human verification. Save the roadmap to generate study topics, a project and practice questions. The interview action preselects the job in the existing setup flow. Submitting on another site remains manual.

The comparison shows match counts immediately. JOB_FIT_MODEL defaults to local llama3.2:3b with a 15-second generation budget including queue time. If AI fails the UI still shows matched and missing skills and offers a retry. Update publisher links in backend/app/data/resource_links.py. Saved roadmap phases refresh their links at read time.

Opening résumé evidence requests short summaries from local Llama. Each skill uses up to three distinct project names or two matching experience excerpts. A skill-list entry alone does not establish project experience. If the model skips a project, the server uses a concise list of the selected names. These summaries do not change match scores.

## Learning hours

The effort catalog estimates focused study and practice through a small demonstrable task. The ranges are planning assumptions, not measured completion times. Missing skills include learning the fundamentals, guided practice and a small independent implementation. Partial skills assume related experience and focus on filling gaps and verifying the result. Frameworks assume basic language knowledge, cloud platforms cover deploying a single service, and advanced ML topics assume Python and introductory ML.

Saved roadmaps recalculate estimates on read. Schedule totals exclude completed items. Interview feedback without a catalog skill receives one to two hours for a review, revision and rehearsal cycle. Other unknown labels have no estimate.
