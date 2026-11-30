# EC2 deployment: guided setup

Status: planning and server inspection. CaseFlow has not been deployed to EC2. The existing workflow's deployment job targets ECS/Fargate, not EC2; do not enable that job expecting it to update this server.

The intended host is an existing Ubuntu EC2 instance in `ap-southeast-2`, shared with Model Serve. It is a `t3.micro` and passed all three reported EC2 status checks. Capacity and existing port usage still need checking. A passing EC2 status check does not verify either application.

## 1. Open the server terminal

In AWS Console, select the Sydney region, open **EC2 → Instances**, select the instance, and choose **Connect → EC2 Instance Connect**. Use username `ubuntu`, then choose **Connect**. If connection fails, record the error before changing security groups or restarting the instance.

Alternatively, use your existing SSH key from your own terminal. Keep the private key on your computer; never add it to GitHub or paste it into chat.

First run this read-only command:

```bash
free -h
```

The `available` column estimates memory available for additional workloads. Then collect disk, architecture, listening ports, and container usage:

```bash
df -h /
uname -m
sudo ss -ltnp
sudo docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
sudo docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'
```

These commands do not change the server. If Docker is missing, record that result. Inspect Model Serve's peak usage as well as idle memory before deciding whether the instance can host both projects. Do not run a global Docker prune or replace the existing proxy configuration.

## 2. Choose the public entry point

A purchased domain is optional. A stable public IP can use a publicly trusted IP certificate. Let's Encrypt documents Certbot 5.4+ webroot issuance and six-day IP certificates, which require automated renewal and a web-server reload hook. See the [official Certbot/IP certificate guide](https://letsencrypt.org/2026/03/11/shorter-certs-certbot).

Before configuring TLS, establish whether Model Serve already occupies ports 80 or 443 and whether it has an existing reverse proxy. Integrate a separate CaseFlow route into that proxy, or choose a separate HTTPS listener. Use an Elastic IP if a stable public address is needed; review its AWS cost before allocating one. The currently reported public address is not an Elastic IP.

Keep PostgreSQL, Redis, Gunicorn, and the internal web port off the public interface. Production Django requires HTTPS for secure cookies and redirects. Do not expose the development Compose configuration with DEBUG enabled as a public deployment.

## 3. Intended deployment architecture

```mermaid
flowchart LR
    Commit[GitHub commit] --> CI[Tests and checks]
    CI --> Images[Build images in GitHub Actions]
    Images --> ECR[Amazon ECR]
    CI --> OIDC[Temporary AWS credentials through OIDC]
    OIDC --> SSM[Systems Manager deployment command]
    SSM --> EC2[Existing EC2 / isolated CaseFlow Compose project]
    ECR --> EC2
    Browser --> TLS[HTTPS reverse proxy]
    TLS --> Web[Nginx / React]
    Web --> API[Django / Gunicorn]
    API --> DB[(PostgreSQL persistent volume)]
    API --> Redis[(Redis rate limiting)]
```

This is the target design, not an already configured pipeline. Building images in Actions avoids frontend compilation and dependency installation on the small EC2 host.

The EC2 instance needs an IAM instance role with SSM managed-instance permissions and read access to the CaseFlow image repositories. Preserve any role permissions needed by Model Serve. GitHub needs a separate, scoped deployment role with ECR push and SSM access to the intended instance. Use the destination repository's actual OIDC subject, including immutable IDs if enabled, and restrict deployment to the production environment and intended branch. See [GitHub's AWS OIDC guide](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) and [AWS's Session Manager setup](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/connect-with-systems-manager-session-manager.html).

## 4. Implementation after the host inspection

1. Define a separate CaseFlow directory, Compose project, network, database volume, and free internal web port. Set resource limits based on measured spare capacity.
2. Store production secrets outside Git in a protected server environment file or AWS Secrets Manager. Use `DJANGO_DEBUG=false`, strong unique credentials, exact allowed hosts and HTTPS CSRF origins, and disabled demo mode. Create a new administrator; do not seed public demo credentials.
3. Configure HTTPS and automated certificate renewal, then verify login and secure cookies.
4. Add an EC2 deployment workflow gated by the existing CI jobs. Publish immutable image references, back up the database, run production checks and migrations before switching application images, and wait for health checks.
5. Verify an authenticated report/assignment/transition/comment flow, reporter access isolation, persistence after restart, and that Model Serve still works.
6. Configure off-instance encrypted backups and test restoration into a separate database. Add disk/memory/health and certificate-expiry monitoring, log rotation, and daily expired-token cleanup.
7. Exercise rollback to the previous application images. Database migrations require a separate compatibility and restore plan; reverting an image does not undo database changes.

Do not call CD complete until a GitHub run deploys a known commit to EC2 and the live application passes verification. A single shared EC2 host remains a single point of failure; this design is suitable for a measured portfolio/demo workload, not a claim of high availability.
