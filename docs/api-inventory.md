# API and frontend coverage

The FastAPI schema exposes 147 operations. 117 have a corresponding path in the active app's client flows, including conditional branches. See [implementation status](implementation-status.md) for data sources and limits.

Health, registration, login and email link requests and confirmations are public. Refresh requires the session cookie and a custom header. The API also serves framework documentation. Use /docs locally for payload definitions. Review callers in frontend/src/services/api and their consuming components when updating this table. The inventory test checks only verb and path drift.

| Method and path | SPA action or boundary |
| --- | --- |
| `GET /ready` | Database and schema readiness |
| `GET /admin/operations` | Restricted error and worker monitoring |
| `GET /admin/organizations` | Platform institution directory |
| `PATCH /admin/organizations/{organization_id}` | Platform suspension, restoration or officer recovery in the directory |
| `GET /coding/{scope}` | Published personal problems (scope 0), assignments or staff review |
| `POST /coding/{scope}` | Save immutable draft or revision |
| `POST /coding/{scope}/{key}/verify/{language}` | Check reference using isolated tests |
| `POST /coding/{scope}/{key}/publish` | Approve verified version |
| `POST /coding/{scope}/{key}/assign` | Assign a candidate or the current cohort roster |
| `POST /coding/{scope}/{key}/attempt` | Sample run or single final submission |
| `POST /coding/{scope}/{key}/interview` | Open personal solution interview |
| `GET /organizations` | My memberships and verified inbox |
| `POST /organizations` | Register institution |
| `GET /organizations/{organization_id}` | Role-filtered workspace |
| `GET /organizations/{organization_id}/students` | Filtered dashboard, directory and analytics |
| `GET /organizations/{organization_id}/students.csv` | Download all matching rows |
| `GET /organizations/{organization_id}/students/{member_id}` | Assigned or staff-visible profile |
| `PUT /organizations/{organization_id}/students/{member_id}/mentor` | Assign or clear primary mentor |
| `PATCH /organizations/{organization_id}/progress-sharing` | Candidate progress consent and support request |
| `POST /organizations/{organization_id}/student-import` | Preview and confirm CSV invitations |
| `GET /organizations/{organization_id}/audit` | Organization administrative history |
| `POST /organizations/{organization_id}/departments` | Add department |
| `POST /organizations/{organization_id}/cohorts` | Add cohort |
| `POST /organizations/{organization_id}/invitations` | Invite by email |
| `DELETE /organizations/{organization_id}/invitations/{invitation_id}` | Revoke invitation |
| `POST /organizations/{organization_id}/invitations/{invitation_id}/respond` | Accept or decline |
| `PATCH /organizations/{organization_id}/members/{member_id}` | Change role or cohort |
| `DELETE /organizations/{organization_id}/members/{member_id}` | Leave or remove member |
| `POST /organizations/{organization_id}/campaigns/analyze` | Extract requirements for review |
| `POST /organizations/{organization_id}/campaigns` | Publish approved drive |
| `GET /organizations/{organization_id}/campaigns` | List accessible opportunities |
| `GET /organizations/{organization_id}/campaigns/{campaign_id}` | Preparation and outcomes |
| `POST /organizations/{organization_id}/campaigns/{campaign_id}` | Submit assessment, update progress, record outcome or close |
| `POST /organizations/{organization_id}/drives` | Publish a placement drive |
| `DELETE /organizations/{organization_id}/drives/{drive_id}` | Withdraw drive |
| `POST /organizations/{organization_id}/reviews` | Assign an assessment to a candidate and reviewer |
| `DELETE /organizations/{organization_id}/reviews/{review_id}` | Delete assignment and work |
| `POST /organizations/{organization_id}/reviews/{review_id}/submit` | Submit a dedicated answer |
| `POST /organizations/{organization_id}/reviews/{review_id}/feedback` | Give feedback on assigned work |
| `GET /health` | Service status |
| `POST /auth/register` | Register |
| `POST /auth/login` | Sign in |
| `POST /auth/refresh` | Rotate browser session |
| `POST /auth/resend-verification` | Resend verification |
| `POST /auth/verify-email` | Confirm email |
| `POST /auth/forgot-password` | Request password reset |
| `POST /auth/reset-password` | Confirm password reset |
| `POST /auth/change-password` | Replace password |
| `POST /auth/deactivate` | Deactivate account |
| `POST /auth/request-reactivation` | Request reactivation |
| `POST /auth/reactivate` | Confirm reactivation |
| `DELETE /auth/account` | Permanently delete account |
| `POST /auth/logout` | End current session |
| `POST /auth/logout-all` | End all sessions |
| `GET /auth/sessions` | List devices |
| `DELETE /auth/sessions/{login_id}` | Revoke a device |
| `GET /auth/me` | Recheck active account |
| `GET /me/usage` | Account limits and consumption |
| `GET /admin/usage` | Administrator usage breakdown |
| `PUT /admin/usage/{user_id}` | Assign configured entitlement |
| `POST /tasks` | Queue authenticated work |
| `POST /tasks/assessments` | Batch pending answers after practice |
| `GET /tasks` | Recent task history |
| `GET /tasks/{task_id}` | Poll status and retrieve result |
| `DELETE /tasks/{task_id}` | Cancel pending work |
| `GET /me/ai-status` | Observed provider availability by operation |
| `GET /me/privacy` | Current consent and retention |
| `PUT /me/privacy` | Update privacy choices |
| `GET /me/export` | Download personal records |
| `GET /me/documents` | View all document versions |
| `GET /me/documents/{resume_id}` | Download private original |
| `POST /me/documents/{resume_id}/versions` | Replace current version |
| `DELETE /me/documents/{resume_id}` | Erase one version and related activity |
| `GET /profile/evidence` | Current version, drive opportunities, gaps and activity |
| `PATCH /profile/evidence` | Choose document, review skills or set target |
| `DELETE /applications/{application_id}` | Remove owned tracking record |
| `GET /profile` | Current account and latest analyzed resume, API only |
| `POST /resume` | Upload file |
| `GET /users/{user_id}/resumes` | Select resume |
| `GET /resume/{stored_filename}/text` | API only |
| `GET /resume/{stored_filename}/parsed` | API only |
| `GET /resume/{stored_filename}/skills` | API only |
| `GET /resume/{stored_filename}/analysis` | Review extracted evidence |
| `GET /users/{user_id}` | API only |
| `POST /jobs/discover/resumes/{resume_id}` | Discover openings |
| `POST /jobs/roles/resumes/{resume_id}` | Suggest roles |
| `POST /jobs/{job_id}/plan/resumes/{resume_id}` | Create job plan |
| `POST /jobs` | Configured publisher only |
| `GET /jobs` | Browse openings |
| `GET /jobs/{job_id}` | Job details |
| `GET /users/{user_id}/learning-preferences` | Load preferences |
| `PUT /users/{user_id}/learning-preferences` | Save preferences |
| `GET /matching/resumes/{resume_id}/jobs/{job_id}` | API only |
| `GET /semantic-matching/resumes/{resume_id}/jobs/{job_id}` | API only |
| `GET /hybrid-matching/resumes/{resume_id}/jobs/{job_id}` | API only |
| `GET /matching/resumes/{resume_id}/jobs` | Compare openings |
| `GET /matching/resumes/{resume_id}/jobs/{job_id}/explanation` | Match breakdown |
| `GET /matching/resumes/{resume_id}/jobs/{job_id}/ai-explanation` | Why it fits |
| `GET /matching/resumes/{resume_id}/jobs/{job_id}/skill-proof` | Skill proof |
| `GET /recommendations/resumes/{resume_id}` | Recommendations |
| `GET /roadmaps/resumes/{resume_id}/jobs/{job_id}` | Open roadmap |
| `PATCH /roadmaps/items/{item_id}/progress` | Update progress |
| `GET /roadmaps/resumes/{resume_id}/jobs/{job_id}/schedule` | Schedule |
| `GET /skill-gap/resumes/{resume_id}/jobs/{job_id}` | Skill gaps |
| `GET /learning-resources/{skill}` | Resources without preferences |
| `GET /users/{user_id}/learning-resources/{skill}` | Personalized resources |
| `POST /applications` | Track application |
| `GET /applications/{application_id}` | API only |
| `GET /users/{user_id}/applications` | Tracked jobs |
| `PATCH /applications/{application_id}/status` | Update status |
| `GET /interview-preparation/resumes/{resume_id}/jobs/{job_id}` | API only |
| `POST /interview-sessions` | Legacy API only |
| `GET /interview-sessions/{session_id}/questions` | Legacy API only |
| `GET /interview-sessions/{session_id}/next-question` | Legacy API only |
| `GET /interview-sessions/{session_id}/progress` | Legacy API only |
| `PATCH /interview-sessions/{session_id}/status` | Legacy API only |
| `POST /interview-sessions/{session_id}/answers` | Legacy API only |
| `POST /interview-sessions/{session_id}/answers/{answer_id}/evaluate` | Legacy API only |
| `POST /interview-sessions/{session_id}/answers/{answer_id}/evaluate-llm` | Legacy API only |
| `GET /interview-sessions/{session_id}/report` | Legacy API only |
| `POST /interview-preparation/resumes/{resume_id}/jobs/{job_id}/blueprint` | API only |
| `GET /interview-preparation/blueprints/{blueprint_id}` | API only |
| `DELETE /interview-preparation/blueprints/{blueprint_id}` | API only |
| `GET /interview-preparation/resumes/{resume_id}/blueprints` | API only |
| `POST /interview-preparation/resumes/{resume_id}/quick-start` | Start practice |
| `GET /interview-preparation/resumes/{resume_id}/sessions` | Practice history |
| `POST /interview-preparation/blueprints/{blueprint_id}/sessions` | API only |
| `GET /interview-preparation/sessions/{session_id}` | Review session |
| `POST /interview-preparation/sessions/{session_id}/start` | API only |
| `POST /interview-preparation/sessions/{session_id}/answers` | Submit answer |
| `POST /interview-preparation/sessions/{session_id}/answers/{answer_id}/run-code` | Replay exact final source for a linked answer, API only |
| `POST /interview-preparation/sessions/{session_id}/answers/audio` | Optional voice upload |
| `POST /interview-preparation/sessions/{session_id}/adaptive-decision` | Choose follow-up |
| `POST /interview-preparation/sessions/{session_id}/answers/{answer_id}/evaluate` | Grade answer |
| `GET /interview-preparation/sessions/{session_id}/answers/{answer_id}/evaluation` | Client helper only |
| `GET /interview-preparation/sessions/{session_id}/scorecard` | Review scores |
| `POST /interview-preparation/sessions/{session_id}/proctoring-events` | Record event |
| `GET /interview-preparation/sessions/{session_id}/proctoring-summary` | Integrity review |
| `POST /interview-preparation/sessions/{session_id}/answers/{answer_id}/model-answer` | Request exemplar |
| `POST /interview-preparation/sessions/{session_id}/sync-roadmap` | Sync gaps |
| `POST /github/repositories` | Page through authorized repository choices |
| `GET /github/oauth/status` | OAuth setup only |
| `GET /github/oauth/authorize-url` | Start GitHub consent |
| `POST /github/oauth/callback` | Complete GitHub consent |
| `POST /github/oauth/disconnect` | Release local connection |
| `GET /interview-preparation/resumes/{resume_id}/github/discover` | Find repositories |
| `POST /interview-preparation/resumes/{resume_id}/github/analyze` | Analyze repositories |
