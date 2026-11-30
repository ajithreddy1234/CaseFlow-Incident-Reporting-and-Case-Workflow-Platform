# AWS deployment runbook

This is deployment configuration, not evidence of an existing cloud deployment. The user selected a local build with deployment setup. The stack incurs AWS charges when deployed: ALB, NAT gateway, Fargate tasks, Multi-AZ RDS, replicated Redis, logs, and storage. Review your region's costs before creating it.

## 1. Prepare the account and repository

Put the contents of the `caseflow` directory at the root of your GitHub repository. Protect `main` and create a GitHub environment named `production`, restricting deployments to `main` and optionally requiring reviewers. Configure AWS CLI authentication for an infrastructure administrator. No long-lived AWS keys are required in GitHub.

Obtain a validated ACM certificate for your application hostname in the deployment region. If your account already has GitHub's OIDC provider, pass its ARN rather than creating a duplicate. The region must have at least two availability zones and support the selected RDS/ElastiCache instance classes and PostgreSQL version.

```bash
aws cloudformation deploy \
  --region ap-south-1 \
  --stack-name caseflow-production \
  --template-file infra/aws/stack.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    DomainName=incidents.example.com \
    CertificateArn=YOUR_VALIDATED_ACM_CERTIFICATE_ARN \
    GitHubOwner=YOUR_GITHUB_OWNER \
    GitHubRepository=YOUR_REPOSITORY \
    DesiredCount=0
```

Replace the example values. Use `ExistingGitHubOidcProviderArn=...` when applicable. The default RDS version is 17.11; use `DatabaseEngineVersion` to select another supported PostgreSQL 17 minor version. Check availability with `aws rds describe-db-engine-versions --engine postgres --engine-version 17.11` in your region.

The initial service has zero tasks because the ECR repositories do not contain application images yet. DNS should point your hostname to the `LoadBalancerDns` stack output. Keep DNS-only mode when using an external DNS provider until the first deployment passes its HTTPS health check.

## 2. Configure GitHub repository variables

Read CloudFormation Outputs in the AWS console or with:

```bash
aws cloudformation describe-stacks --stack-name caseflow-production \
  --query 'Stacks[0].Outputs' --output table
```

| GitHub Actions repository variable | Value |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | `DeployRoleArn` output; must be a repository variable because it gates the deploy job |
| `AWS_REGION` | Deployment region |
| `ECR_API_REPOSITORY` | `BackendRepository` output (name, not URI) |
| `ECR_WEB_REPOSITORY` | `FrontendRepository` output (name, not URI) |
| `ECS_CLUSTER` | `Cluster` output |
| `ECS_SERVICE` | `Service` output |
| `APP_URL` | `AppUrl` output |

Push to `main` or dispatch the workflow. Backend, frontend, browser, infrastructure, and container checks must all pass before deployment. Pull requests never deploy. With `AWS_DEPLOY_ROLE_ARN` unset, CI runs and deployment is skipped.

The deploy job obtains short-lived AWS credentials through OIDC constrained to this repository's `production` environment. It builds images, pushes unique immutable tags, resolves image digests, and invokes `scripts/deploy_ecs.py`.

The script runs production security checks and migrations in a one-off task before replacing the live service, aborts if migrations fail, updates the service to at least two tasks, waits for stability, and verifies that the requested task definition actually won. An automatic rollback is reported as a failure, not a successful deployment.

## 3. Bootstrap the administrator

Install the AWS Session Manager plugin locally. Using an authorized operator identity with ECS Exec permissions, find a running task and start an interactive management command:

```bash
aws ecs list-tasks --cluster YOUR_CLUSTER --service-name YOUR_SERVICE
aws ecs execute-command --cluster YOUR_CLUSTER --task YOUR_RUNNING_TASK_ARN \
  --container api --interactive --command 'python manage.py createsuperuser'
```

Enter email, display name, and a strong password at the prompts. Passwords are not supplied in command arguments. ECS Exec is enabled in the template; the GitHub deployment role does not receive permission to execute interactive commands. Demo accounts are never seeded in production.

Public registration defaults to disabled. If you want users to create reporter accounts, update `AllowRegistration=true` in the stack, preserving the current service image and desired count as described below. Administrators can then promote selected accounts in Team & access. Operators can also create users through Django management tooling.

## 4. Infrastructure updates and rollback

CI changes the ECS task definition and desired count outside CloudFormation. Before a later infrastructure update, set `DesiredCount` to the current intended count (normally 2) and `ImageTag` to a valid application image tag from the last successful workflow. Both ECR repositories use the same tag. Otherwise a stack update could restore the bootstrap image or zero task count. After an infrastructure update, run the deployment workflow again to restore digest-pinned task definitions. Review CloudFormation change sets and drift before applying updates.

The deployment script prints the previous task definition ARN. To roll application code back:

```bash
aws ecs update-service --cluster YOUR_CLUSTER --service YOUR_SERVICE \
  --task-definition PREVIOUS_TASK_DEFINITION_ARN
aws ecs wait services-stable --cluster YOUR_CLUSTER --services YOUR_SERVICE
```

Use backward-compatible migrations with an expand/contract rollout. Code rollback does not undo database migrations. Restore a database snapshot to a new instance if a data rollback is required, then deliberately update the application connection. Do not run destructive schema reversals automatically.

## 5. Operations

- Subscribe an operator to the `AlarmTopicArn` SNS topic and confirm the subscription. CPU and low-database-storage alarms are included; add ALB 5xx, unhealthy targets, and latency alarms for your service objectives.
- Inspect API/web logs in the `LogGroup` output; logs retain 30 days. ECS container insights is enabled.
- RDS is private, encrypted, Multi-AZ, backed up for 14 days, deletion-protected, and snapshotted on replacement/deletion. Exercise a restore before relying on backups.
- Redis uses private networking, TLS, an authentication secret, encryption at rest, and automatic failover. It contains throttle counters, not application records.
- Run `flushexpiredtokens` daily. Monitor log volume and audit table growth. There is no audit deletion API.
- Secrets are injected from Secrets Manager. Changing a secret requires new tasks. Database credentials and Redis auth tokens must be rotated in coordination with their services.
- The stack uses one NAT gateway for outbound access. For stronger availability, add a NAT gateway per availability zone with separate private route tables, or suitable VPC endpoints. Two application tasks do not remove this egress dependency.
- The database account owns the application schema to allow the one-off migration task. For stricter production separation, create a migration role and a least-privilege runtime role, and use separate task secrets.
- Application hosts must match `DJANGO_ALLOWED_HOSTS`; the ALB health route supplies a local host header so readiness probes work independently of public DNS.
- The frontend and backend use the same origin. TLS terminates at the ALB, whose security group is the only source allowed to reach web tasks. Nginx forwards the trusted protocol to Django.

Deletion is intentionally not automatic. Retained ECR repositories/secrets and RDS snapshots can continue to incur storage charges after a stack is removed. Disable RDS deletion protection only as part of an explicitly reviewed teardown.

## Reference documentation

- [AWS ECS secret injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html)
- [AWS IAM OIDC CloudFormation resource](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-iam-oidcprovider.html)
- [GitHub Actions ECS deployment](https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/amazon-elastic-container-service)
- [Django deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/)
- [RDS PostgreSQL release calendar](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html)
