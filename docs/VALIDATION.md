# Validation record

Verified locally and in GitHub Actions on 30 November 2026. The application also has a private EC2 release.

| Check | Result |
| --- | --- |
| Backend tests against PostgreSQL 17 | 39 passed |
| Backend application coverage | 96% |
| Frontend component/API-client tests | 9 passed |
| TypeScript and Vite production build | Passed |
| Database migration consistency | No pending model changes |
| OpenAPI generation and validation | Passed, no schema warnings |
| Django production security checks | Passed, no warnings |
| AWS CloudFormation validation (`cfn-lint`) | Passed |
| Python dependency audit | No known vulnerabilities in pinned runtime dependencies |
| npm dependency audit | No known vulnerabilities after upgrading Vitest |
| Docker images | Both built successfully |
| Docker Compose startup | PostgreSQL, Redis, API, and web healthy; migrations completed |
| Proxy smoke checks | Login, CSRF, HTTP-only cookie, dashboard, filtered API, SPA routes, logout passed |

Browser verification used the running React application and real Django/PostgreSQL API. It covered administrator login, report creation, assignment, comments, all five workflow states, resolution notes, closure, and the resulting activity log. Desktop (1440 × 1000) and mobile (390 × 844) layouts were inspected, including mobile navigation. Navigation highlighting and route scroll behavior were corrected. The final containerized application was also opened and signed into successfully at http://localhost:8080.

Security tests cover reporter visibility across list/detail/search/comments/activity/dashboard, privilege injection, unauthenticated access, refresh-token replay, logout revocation, CSRF, login throttling, disabled users, password changes, stale writes, invalid transitions, assignment restrictions, and immutable audit records. A PostgreSQL concurrency test verifies that simultaneous claims produce one successful assignment and one conflict. Deployment orchestration tests verify failure handling before service updates and detection of automatic rollback.

## Verification boundaries

- GitHub Actions [run 46424140496](https://github.com/ajithreddy1234/caseflow/actions/runs/46424140496) passed for commit `0dc73947f373a97965f2e301512b07a32c0adbca`: 39 backend tests (97% coverage on the CI runner), 9 frontend tests, and 3 Playwright browser tests. Infrastructure and Docker smoke checks also passed. The same five CI jobs passed in the [existing repository pull request run 46426131838](https://github.com/ajithreddy1234/CaseFlow-Incident-Reporting-and-Case-Workflow-Platform/actions/runs/46426131838).
- The AWS deployment job was skipped because no AWS deployment role is configured. A green CI run does not establish successful cloud deployment.
- The EC2 Compose smoke test passed locally. It checks Django production settings, PostgreSQL migrations, the React fallback route, API health, HTTPS redirects, and the Secure attribute on the CSRF cookie. Both CloudFormation templates passed linting.
- The first private EC2 release uses Docker Compose on the existing Ubuntu instance. ECR publishing, SSM invocation, automated release from GitHub, and public HTTPS remain unverified.
- Dependency audits report known advisories at the time of execution; they are not a guarantee against all vulnerabilities.

The local Docker application is retained for use. Temporary Vite/Django development servers and the separate test PostgreSQL container are stopped after verification. Start or stop the delivered application with the commands in the README.
