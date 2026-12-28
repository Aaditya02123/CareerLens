# Institutions and personal workspaces

Use Account → Organizations with an active verified personal account. Register a university, college or training institute to create its first administrator. Registration is self-service. Names are display labels and can collide. Verify the institution independently before accepting an invitation. No institutional accreditation, domain verification or automatic email-domain enrollment is implied.

## Enrollment and preparation

1. An organization administrator creates a department, adds a cohort and invites staff and students. A person can have one role and at most one current cohort per organization. Cohort membership implies the department. Candidates can also enroll without a cohort.
2. The recipient signs in or registers with the invited email and accepts or declines in Account → Organizations. Delivery uses the encrypted email queue where enabled. In direct mode a failed notification leaves the invitation available in the inbox. An email contains no access token. Invitations last seven days. Revoke and reissue to correct an address or role.
3. An officer can assign an enrolled candidate to a cohort, publish a drive with scheduling instructions and assign a preparation prompt to one mentor and one candidate. The candidate explicitly submits a final text response. The assigned mentor returns one final feedback message. Administrators and officers see status and prompt only. Removing an assignment permanently removes its response and feedback.
4. Select another institution to change context. Leaving removes that membership, associated review work and invitations issued through it. Personal learning, uploaded files, interviews, account settings and other memberships remain. Appoint another administrator before the final administrator leaves or changes role.

## Permission boundaries

| Principal | Permitted operations |
| --- | --- |
| Platform administrator | List institution metadata, suspend or restore institutions, recover an administrator from an existing placement officer if no admin membership remains, administer usage and operations, publish shared jobs |
| Organization administrator | Manage organizational structure, roles, enrollments and invitations, view audit history and manage drives and review assignments |
| Placement officer | Invite candidates, manage candidate cohorts and their own invitations, view candidate and mentor directory, manage drives and assignments |
| Mentor | View assigned students and their dedicated submissions, provide feedback |
| Candidate | View own cohort drives and assigned work, submit answers and read feedback |

Configure PLATFORM_ADMIN_IDS as a comma-separated list of trusted numeric account IDs in the server environment. Restart API and workers after changes. Never derive platform authority from a tenant role. Existing USAGE_ADMIN_IDS and JOB_PUBLISHER_USER_IDS retain narrower authority. Open /platform to access the directory, governance, operations and usage controls. GET /admin/organizations accepts an after cursor. PATCH /admin/organizations/{organization_id} accepts either a suspended boolean or recover_member_id. Verify identity and institutional authorization independently before recovery. A suspended institution cannot read its workspace or accept invitations. Personal accounts remain usable. Platform status never grants automatic access to a roster, student submissions or personal files.

## Implementation and lifecycle

Apply Alembic 0013_organizations before running this version. The migration creates eight institution tables. The initial legacy migration also loads current metadata on fresh installations. The versioned Core definitions are frozen for migration reproducibility. Do not edit v1 definitions for later schema changes.

Every workspace route resolves a signed session and a fresh membership for the organization path. Membership IDs are distinct from account IDs. The repository scopes nested reads and writes by organization. Composite foreign keys enforce matching tenant IDs on departments, cohorts, invitations, mentor and candidate references. PostgreSQL row locks serialize mutation and permission checks per institution. Private endpoints still require individual ownership. No client header, role claim or institution ID extends access to existing personal assessments, files or reports. This is application-level authorization with database referential constraints. Database operator access must be controlled separately.

Audit events commit with administrative actions. The most recent 100 events are returned first. Supply before with the last event ID for older records. Events omit email addresses, submissions and feedback. Membership role changes invalidate sent invitations. Remove existing review assignments before a role change. Expired invitations are hidden and purged on the next invitation in that institution. Personal export includes memberships and candidate review work. Account erasure clears memberships, pending invitations and linked work, and nulls audit actor references. It never deletes another person's account. Prefer at least two active administrators for continuity. If all administrators delete their accounts and no placement officer remains, operator intervention is required. The service does not automatically promote a student or mentor.

The review flow uses its own prompt and response, without attaching a candidate's personal interview. Bulk imports, automatic placement applications, institutional AI scoring and sharing individual account documents are outside this release.
