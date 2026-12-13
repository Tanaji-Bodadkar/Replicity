# Earlier authentication scaffold — deferred

## Sequencing update

The user has reprioritized the project to the traffic snapshot dashboard. Authentication and team administration are deferred. This document records the earlier foundation scaffold, which can be revisited for multi-user rollout. Follow `PRODUCT_PLAN.md` for the current MVP.

## Scope

Establish the API and web app shells; user login; organization membership and roles; organization-scoped project CRUD; audit events; and a CI lint workflow. The intended roles are platform admin, organization admin, project manager, analyst, and viewer.

## Earlier implementation notes

- SQLAlchemy entities for users, organizations, memberships, projects, and audit events.
- Password verification with PBKDF2-HMAC-SHA256 and signed, expiring HS256 bearer tokens.
- A one-time local bootstrap command to create the first organization administrator.
- Organization list and project create/read/update/delete API routes. Cross-organization project queries are scoped by both `org_id` and project ID, returning 404 when the resource is outside the caller's organization.
- Platform-admin organization creation and role-aware organization lists.
- Project fields for a study-area name and optional GeoJSON boundary, so location belongs to the project rather than a global city setting.
- Role checks on project mutations: organization admins and project managers can manage projects; analysts and viewers are read-only.
- Member listing, direct assignment of existing users, expiring one-time invitations for new users, invite acceptance, member role changes, and removal. The last organization admin cannot be demoted or removed.
- Audit events for project, organization, and membership changes, with an organization-admin audit read endpoint.
- The earlier dashboard mockup and its synthetic values were superseded by a snapshot-first preview. The current UI has a location field, five-minute timeline, source setup state, congestion-analysis state, and evidence-grounded Q&A placeholder. No traffic data or model is connected.
- Authentication, organization, membership, project, and audit API scaffolding described below remains in place but is not the current delivery focus.

## Run the current dashboard preview

From `apps/web`, run `npm install` once and then `npm run dev`. The dashboard preview does not require an account or API; all sample values are labelled **SIMULATED**.

The API and auth setup below describe deferred scaffolding. It is not needed to view the dashboard preview.

SQLite is configured only as a local development default. Set `DATABASE_URL` to PostgreSQL before shared or production use. CI currently runs lint only.

## Earlier authentication scaffold notes

- Frontend project editing/deletion and an audit log view.
- Map-based boundary drawing/import, database migrations, and CI type checks.
- A tenant-isolation verification gate. It has not been run in this increment.
- Production PostgreSQL/PostGIS configuration. Local preview uses SQLite; Docker is not available in the current environment.

This is a product dashboard increment, not a passed analytics gate. No traffic model is connected yet, and no test suite was added or run in this increment.
