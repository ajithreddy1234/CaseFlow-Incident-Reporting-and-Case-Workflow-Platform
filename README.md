# CaseFlow

A full stack incident management workspace built with React, TypeScript, Django REST Framework, PostgreSQL, JWT, Docker, and GitHub Actions. AWS deployment infrastructure is included; this delivery is local, as requested.

## Start the application

Install Docker Desktop (or Docker Engine with Compose v2), start Docker, and run from this directory:

```bash
bash scripts/dev.sh
```

Open **http://localhost:8080**. The script copies `.env.example` to `.env` only if needed, builds both images, starts PostgreSQL/Redis/API/web, applies migrations, waits for health checks, and seeds the local demo. Data survives container restarts.

| Email | Role |
| --- | --- |
| admin@caseflow.local | Administrator |
| responder@caseflow.local | Responder |
| reporter@caseflow.local | Reporter |

The default local demo password is **`CaseFlow-demo-2026!`**, configured by `CASEFLOW_DEMO_PASSWORD` in `.env`. Demo seeding is disabled when `DJANGO_DEBUG=false`. Rerunning the seed does not reset existing passwords or duplicate incidents. These credentials are for local demonstration only.

If port 8080 is occupied, change `WEB_PORT` in `.env` and rerun the script. All published ports bind to localhost. PostgreSQL and Redis are reachable only inside the Compose network.

```bash
docker compose logs -f --tail=100  # Logs
docker compose down              # Stop; retain database volume
bash scripts/backup.sh            # PostgreSQL custom-format backup in work/backups/
docker compose exec api python manage.py createsuperuser
```

## What is implemented

- Incident reporting, details, editing, assignment, claiming, and a five-state workflow.
- Search by title, description, service, or `CF-0001` reference; status, priority, category, ownership, sorting, and pagination.
- Role-specific dashboards with live database counts, seven-day trends, resolution time, status distribution, and activity.
- Comments and immutable audit events; closed records remain readable.
- Email/password registration and login; new accounts can only become reporters.
- Short-lived JWT access tokens held in memory; rotating HTTP-only refresh cookies, CSRF protection for cookie authentication, logout revocation, and throttling.
- API-enforced role/object authorization, row locking, and optimistic version checks.
- Administrator team controls with protections against self-demotion and deactivating owners of non-closed work.
- Responsive React screens, reusable controls, accessible dialogs, loading/error/empty states, and form validation.
- Docker images, database migrations, seed command, automated tests, OpenAPI schema, CI, and optional AWS CD.

## Roles and workflow

| Action | Reporter | Responder | Administrator |
| --- | --- | --- | --- |
| Report an incident | Yes | Yes | Yes |
| Read incidents / comments / activity | Own reports | All incidents | All incidents |
| Edit details | Own Open reports | Assigned cases; own Open reports | Any non-closed case |
| Claim an unassigned incident | No | Yes | Assign through controls |
| Assign / reassign | No | No | Yes |
| Triage / start / resolve | No | Assigned cases | Yes |
| Confirm closure | Own resolved reports | Assigned resolved cases | Yes |
| Reopen a closed case | No | No | Yes, with a reason |
| Manage users / view authentication audit events | No | No | Yes |

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> Triaged
    Triaged --> In_progress: assignee required
    In_progress --> Resolved: resolution required
    Resolved --> Closed
    Resolved --> In_progress
    Closed --> Open: administrator + reason
```

Every mutation is validated on the server. Requests with stale `version` values receive HTTP 409. Unauthorized incident IDs return 404 to reporters. Role claims supplied by clients are ignored; authorization uses the current database user. Incidents and comments cannot be deleted through the API. PostgreSQL rejects audit UPDATE/DELETE operations through a database trigger. This is an application audit trail, not a cryptographic or externally managed tamper-proof ledger.

## Repository

```text
backend/                 Django settings, models, services, API, migrations, tests
frontend/                React/TypeScript application, component and browser tests
deploy/                  Nginx reverse proxy and security headers
infra/aws/stack.yaml     AWS CloudFormation infrastructure
scripts/                 Local startup, backup, ECS deployment
.github/workflows/       CI and optional OIDC-authenticated deployment
docs/                    API schema, deployment runbook, validation record
```

```mermaid
flowchart LR
    Browser[React / TypeScript] --> Proxy[Nginx / same origin]
    Proxy --> API[Django REST / Gunicorn]
    API --> DB[(PostgreSQL)]
    API --> Cache[(Redis throttling)]
```

## Native development

Use Python 3.13 and Node 22. The Docker route above requires neither installed on the host.

```bash
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements-dev.txt
export DJANGO_DEBUG=true
export DATABASE_URL='postgresql://YOUR_USER:YOUR_PASSWORD@localhost:5432/caseflow'
export CASEFLOW_DEMO_PASSWORD='CaseFlow-demo-2026!'
python backend/manage.py migrate
python backend/manage.py seed_demo
CSRF_TRUSTED_ORIGINS=http://127.0.0.1:5173 python backend/manage.py runserver 127.0.0.1:8100
```

In a second terminal:

```bash
cd frontend
npm ci
API_PROXY_TARGET=http://127.0.0.1:8100 VITE_DEMO_MODE=true npm run dev
```

Open http://127.0.0.1:5173. Without `DATABASE_URL` or `POSTGRES_HOST`, DEBUG mode permits SQLite for a quick UI trial. Use PostgreSQL for full verification: SQLite does not provide equivalent row locking or the database audit trigger.

## Tests and checks

Activate the Python environment and point `DATABASE_URL` at a disposable local PostgreSQL database whose user can create test databases:

```bash
cd backend
DJANGO_DEBUG=true pytest --cov=cases --cov-report=term-missing --cov-fail-under=90
DJANGO_DEBUG=true python manage.py makemigrations --check --dry-run
DJANGO_DEBUG=true python manage.py spectacular --validate --fail-on-warn --file ../docs/openapi.yaml
cd ../frontend
npm ci
npm test
npm run build
```

The tests include unauthorized object reads/writes, registration privilege injection, refresh replay, CSRF, disabled users, password revocation, invalid workflow transitions, stale writes, comments, audit immutability, simultaneous claims, and deployment failures. Frontend tests exercise forms, server errors, duplicate submissions, token refresh, and authentication headers.

For the Playwright suite, first migrate and seed a **separate disposable PostgreSQL database**, export its `DATABASE_URL` and `CASEFLOW_DEMO_PASSWORD`, and activate the Python environment. Stop development servers so the test suite starts its own processes against that database:

```bash
cd frontend
npx playwright install chromium
npm run test:e2e
```

`E2E_PYTHON` can select a Python executable. `E2E_BASE_URL` can target an already-running disposable instance. The suite creates persistent test incidents; do not target production. GitHub CI runs this suite in a separate database.

## API contract

The complete contract is in [docs/openapi.yaml](docs/openapi.yaml). An authenticated `GET /api/schema/` returns the generated schema. Authentication endpoints use the same origin and a CSRF cookie/header; protected APIs use `Authorization: Bearer <access>`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health/` | Database readiness |
| GET | `/api/auth/csrf/` | CSRF initialization |
| POST | `/api/auth/register/`, `/login/`, `/refresh/`, `/logout/` | Under the `/api/auth` prefix |
| GET | `/api/auth/me/` | Current user |
| GET / POST | `/api/incidents/` | List / report |
| GET / PATCH | `/api/incidents/{id}/` | Detail / versioned edit |
| POST | `/api/incidents/{id}/assign/` | `{assignee_id, version}` |
| POST | `/api/incidents/{id}/claim/` | `{version}` |
| POST | `/api/incidents/{id}/transition/` | `{status, version, note}` |
| GET / POST | `/api/incidents/{id}/comments/` | Paginated comments / `{body}` |
| GET | `/api/incidents/{id}/activity/` | Paginated audit events |
| GET | `/api/dashboard/`, `/api/audit/`, `/api/assignees/` | Dashboard, audit, eligible owners |
| GET / PATCH | `/api/users/`, `/api/users/{id}/` | Admin user list / `{role, is_active}` |

List parameters: `search`, `status`, `priority`, `category`, `scope=mine|unassigned|all`, `ordering=created_at|-created_at|updated_at|-updated_at|title`, `page`, `page_size` (maximum 100). Default page size is 12. Errors use `{detail, errors}`; CSRF middleware can return a standard Django 403 response, which the frontend handles.

Access tokens expire after 10 minutes; refresh cookies expire after one day and rotate on use. Logout blacklists the refresh token and clears browser memory. An already issued bearer token can remain valid until expiry; deactivating a user or changing their password also rejects their token. Credentials are never stored in localStorage or sessionStorage.

## Deployment and operation

For the existing EC2 server, start with [docs/EC2_DEPLOYMENT.md](docs/EC2_DEPLOYMENT.md). For the separate ECS/Fargate architecture, follow [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md). The included automated deployment job currently targets ECS; EC2 deployment must be configured before it can run. AWS resources have **not** been created by this build.

This implementation replaces the older Django-template application on the integration branch. The original application remains in repository history and on `main` until the pull request is merged. Its database, evidence uploads, maps, and public-alert features are not migrated into this incident-management application. See [docs/INTERVIEW_GUIDE.md](docs/INTERVIEW_GUIDE.md) for the architecture and verified delivery status.

Production requires a secret key, PostgreSQL, shared Redis, valid allowed hosts, HTTPS, and a trusted proxy configuration. Demo mode is disabled in deployment builds; public registration is disabled by default in the AWS template. Schedule `python manage.py flushexpiredtokens` daily in your operations environment to remove expired token records. Rotate secrets through Secrets Manager, then redeploy tasks to load new values.

The scope is a single organization workspace. Email verification, self-service password recovery, file attachments, SSO, multi-tenant organization isolation, and external notifications are not part of the supplied requirements. Administrative password recovery is available through Django's `changepassword` command.

See [docs/VALIDATION.md](docs/VALIDATION.md) for what was executed locally and the remaining cloud verification boundary.
