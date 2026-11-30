# Explaining CaseFlow in an interview

## A concise project description

“CaseFlow is a single-organization incident management platform. I used React and TypeScript for the UI, Django REST Framework for APIs, and PostgreSQL for persistent data. Reporters submit and track their incidents; responders handle assigned cases; administrators assign work and manage users. The backend validates a five-state workflow and records an audit trail. Docker makes the runtime reproducible, and GitHub Actions checks the backend, frontend, browser flows, infrastructure, and containers.”

Describe your use of development tools and assistance honestly. Practice explaining the code and tradeoffs rather than memorizing the paragraph.

## Trace one request

1. The user submits a React form; client validation catches missing fields and the UI displays loading or errors.
2. The API client sends the JWT access token to the same-origin Nginx proxy, which forwards `/api/` to Gunicorn and Django.
3. Django authenticates the current user, restricts the object queryset, and validates the requested action. Frontend hiding is only a convenience; API permissions enforce access.
4. A database transaction locks the incident, checks its version and workflow rules, updates it, and creates the audit event.
5. React refreshes API-backed query data to display the new state. A stale write returns HTTP 409 so it cannot silently overwrite another user's update.

## Questions to be ready for

| Question | Explain with a concrete example |
| --- | --- |
| Why PostgreSQL? | Relational constraints, transactions, row locks, and database enforcement of audit immutability. SQLite is only a development convenience and does not provide the same concurrency guarantees. |
| Why both role and object authorization? | A reporter has permission to read incidents, but only their own. An authenticated reporter still cannot read another reporter's incident by guessing its ID. |
| How do you prevent invalid transitions? | The service layer checks the current state, requested next state, role, assignment, and resolution data. Starting work requires an assignee; resolving requires a resolution note. |
| What happens when two responders claim one case? | Row locking serializes the updates; the winner succeeds and the other request receives a conflict. A PostgreSQL concurrency test covers this. |
| How are tokens stored? | The short-lived access token stays in browser memory. The refresh token uses an HttpOnly cookie, rotates on refresh, and is blacklisted on logout. CSRF protects cookie-based authentication endpoints. |
| Does logout instantly revoke every token? | The refresh token is revoked; an already issued access token may remain valid until its short expiry. User deactivation and password changes also invalidate authentication. |
| Why Redis? | Shared request throttling across Gunicorn workers. A per-process memory cache would produce inconsistent rate limits. |
| Is the audit trail tamper-proof? | The application exposes no update/delete API and PostgreSQL rejects audit updates/deletes. It is not an external cryptographic ledger; a privileged database operator is outside that guarantee. |
| What does CI prove? | The verified run passed 39 backend tests, 9 frontend tests, 3 browser tests, dependency audits, infrastructure validation, and Docker startup/smoke checks. It does not prove zero bugs or successful AWS deployment. |
| What is the EC2 tradeoff? | A shared single host is simpler but has limited memory and a shared failure domain. Production scaling could separate the database, add multiple app instances, and use the supplied ECS architecture after live validation. |

## Delivery status you can claim today

- Implemented and tested the full-stack application locally with Docker and PostgreSQL.
- Executed GitHub Actions in the intended GitHub repository. See the validation record for the run and results.
- Implemented separate deployment configurations for ECS and EC2. EC2 uses GitHub OIDC, ECR, Systems Manager, and Docker Compose.
- AWS deployment and EC2 continuous deployment are pending. Do not say the application is live on AWS until the deployment and application checks have actually completed.

The existing repository previously contained a different Django-template implementation with evidence uploads, maps, and public alerts. The new implementation satisfies the supplied incident-management requirements; it does not migrate that older application's records or preserve all of its separate features. Its original history remains available.
