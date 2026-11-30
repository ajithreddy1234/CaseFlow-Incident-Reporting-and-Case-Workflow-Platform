# Deploy CaseFlow to an existing EC2 instance

This runbook uses an Ubuntu EC2 instance in `ap-southeast-2`. The available host is a `t3.micro` shared with Model Serve. The first release is running privately over an SSH tunnel. AWS provisioning for GitHub-based deployment and public HTTPS are pending.

## 1. Check the existing server

In the [Sydney EC2 console](https://ap-southeast-2.console.aws.amazon.com/ec2/home?region=ap-southeast-2#Instances:), select the Model Serve instance. Choose **Connect → EC2 Instance Connect → Connect using a Public IP**. Use username `ubuntu`, then choose **Connect**. If the tab is missing or shows an error, use **SSH client** with the key already on your computer. See [AWS connection instructions](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-connect-methods.html).

In the server terminal, run `free -h` first. The `available` column shows how much memory Linux can provide to another workload. Then collect disk, architecture, listening ports, and container usage.

```bash
df -h /
uname -m
sudo ss -ltnp
sudo docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
sudo docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}'
```

Check memory while Model Serve handles requests as well as when it is idle. A shared host needs space for database growth, image layers, and backups. If it cannot accommodate both workloads, use a larger instance or a separate host. The production Compose config uses one Gunicorn worker, a small PostgreSQL buffer, bounded Redis, and rotated logs. The deployment job builds the images off the server.

## 2. Set up the AWS deployment resources

1. Confirm the host has Docker Engine with the system-wide Compose v2 plugin, AWS CLI v2, curl, and a running SSM Agent at version 3.3.2746.0 or newer. Refer to the [Docker Ubuntu install guide](https://docs.docker.com/engine/install/ubuntu/) and [AWS SSM document requirements](https://docs.aws.amazon.com/systems-manager/latest/userguide/documents.html). Keep the current Docker installation if it already meets these requirements.
2. In EC2, check the instance's IAM role. Add `AmazonSSMManagedInstanceCore` to the existing role, or create an EC2-trusted role and associate it if there is none. Verify the instance appears **Online** under Systems Manager managed nodes. Keep the permissions Model Serve uses. [AWS instance permissions guide](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-instance-permissions.html)
3. In IAM, verify the account has the GitHub OIDC provider `token.actions.githubusercontent.com`, with audience `sts.amazonaws.com`. In GitHub, create a `production` environment and restrict deployment to `main`. Determine the repository's exact OIDC subject for that environment. GitHub may include immutable owner and repository IDs. Repository and owner names and case must match the claim. [GitHub's AWS OIDC guide](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
4. In CloudFormation in Sydney, create a stack named `caseflow-ec2-release` using [ec2-release.yaml](../infra/aws/ec2-release.yaml). Supply your existing instance ID, its IAM role name, and the exact GitHub OIDC subject. Acknowledge IAM resource creation. The stack creates two ECR repositories, grants image pulls to the host role, and creates a GitHub role that can publish images and invoke one deployment command on that host. Record the stack's outputs.

## 3. Install the CaseFlow deployment files on the server

Transfer these four files from the reviewed branch to a working directory on the host. Use your existing SSH connection or download the appropriate source files from your GitHub branch. From the directory containing the repository checkout, run:

```bash
sudo install -d -m 0700 /opt/caseflow
sudo install -m 0644 deploy/compose.ec2.yaml /opt/caseflow/compose.ec2.yaml
sudo install -m 0755 scripts/deploy_ec2.sh /opt/caseflow/deploy-ec2.sh
```

On first setup, generate the Django and database secrets directly into the protected file. Read the comments in [the server example](../deploy/ec2-server.env.example) for the settings, then set the actual origin and port. Use a free loopback port such as `18080`.

```bash
sudo test ! -e /opt/caseflow/server.env && sudo install -m 0600 deploy/ec2-server.env.example /opt/caseflow/server.env
sudo sh -c 'sed -i "s/^DJANGO_SECRET_KEY=$/DJANGO_SECRET_KEY=$(openssl rand -hex 48)/;s/^POSTGRES_PASSWORD=$/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" /opt/caseflow/server.env'
sudoedit /opt/caseflow/server.env
sudo test ! -e /opt/caseflow/aws.env && sudo install -m 0600 deploy/ec2-aws.env.example /opt/caseflow/aws.env
sudoedit /opt/caseflow/aws.env
```

Set `CASEFLOW_HOST` to your public hostname or IP without a port and `CASEFLOW_ORIGIN` to its full HTTPS origin. In `aws.env`, put the `EcrRegistry` value from CloudFormation and confirm the AWS region and repository names. Preserve the live `server.env` and database password on subsequent deploys. Keep both files under root ownership.

## 4. Set up HTTPS

The initial private deployment uses the optional `compose.private.yaml` overlay, which limits each container's memory and adds an Nginx TLS listener at `127.0.0.1:18443`. Keep `compose.private.yaml` and `private-tls.conf` alongside `compose.ec2.yaml` on that host. It uses a host-generated certificate under `/opt/caseflow/tls/` for the localhost origin. The deployment script automatically uses this overlay and checks the private HTTPS endpoint when the overlay is present. Leave `APP_URL` empty for a private deployment.

The web container binds to loopback. Expose only the HTTPS reverse proxy. Keep PostgreSQL, Redis, and Gunicorn on the Compose network.

For public access, first verify the existing proxy and replace the private TLS entry point in a planned change. A stable public IP can use a publicly trusted IP certificate. The current auto-assigned IP can change after stop/start. If you choose an Elastic IP, review its cost and effect on Model Serve before associating it. The certificate lasts six days and needs automated renewal. Certbot 5.4+ supports webroot issuance for IP addresses. [Let's Encrypt's IP certificate guide](https://letsencrypt.org/2026/03/11/shorter-certs-certbot)

Inspect the existing reverse proxy before setting up a listener. If Model Serve already handles ports 80 or 443, add CaseFlow's host separately within that proxy after checking for a conflicting host. An existing service that uses the exact same IP and port needs a different hostname, a separate HTTPS port, or another server for CaseFlow. CaseFlow expects to be served at the root of its origin.

For an Nginx host, configure the HTTP virtual host to serve the ACME challenge from `/var/www/caseflow-acme`. Expose port 80 for validation and 443 for HTTPS according to your access requirements. After a staging certificate succeeds, issue the real certificate and add a TLS virtual host for the CaseFlow IP or hostname. Point it to the issued certificate files and include this upstream configuration:

```nginx
location / {
    proxy_pass http://127.0.0.1:18080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Set the upstream port to match `CASEFLOW_PORT`. Validate the host proxy configuration before reloading it. Set a Certbot renewal hook that validates and reloads the proxy, and test renewal using the dry run. The existing app should pass its health check again after the reload.

## 5. Enable GitHub deployment

Set the following in **Settings → Secrets and variables → Actions → Variables**. The deploy job checks the repository-level role variable to decide whether to run on `main`.

| Variable | Value |
| --- | --- |
| `AWS_DEPLOY_TARGET` | `ec2` |
| `AWS_REGION` | `ap-southeast-2` |
| `AWS_DEPLOY_ROLE_ARN` | CloudFormation output `GitHubRoleArn`. Set this last to enable deployment. |
| `ECR_API_REPOSITORY` | CloudFormation output `ApiRepository` |
| `ECR_WEB_REPOSITORY` | CloudFormation output `WebRepository` |
| `EC2_INSTANCE_ID` | The existing instance ID |
| `EC2_SSM_DOCUMENT` | CloudFormation output `SsmDocument` |
| `APP_URL` | Public HTTPS origin for the final health check. Leave empty for a private endpoint. |

After the pull request is merged and the server is ready, open **Actions → CaseFlow CI and deployment → Run workflow** on `main`. After CI passes, the workflow publishes immutable API and web images to ECR. Systems Manager runs the server's deployment script. The script takes a database backup, checks Django's production settings, applies migrations, and updates the two application containers. The workflow waits for the SSM result and checks HTTPS when `APP_URL` is set.

## 6. Verify the first release

On the server, create a unique administrator using Django's interactive prompt. Add `-f compose.private.yaml` after the first `-f` option if the private overlay is installed.

```bash
sudo sh -c 'cd /opt/caseflow && docker compose --env-file server.env --env-file release.env -f compose.ec2.yaml exec api python manage.py createsuperuser'
```

Public registration and demo seeding are disabled. To create additional reporters or responders, start Django's shell via the same Compose command with `python manage.py shell`. Use an interactive password prompt, then create a user with the appropriate role:

```python
from getpass import getpass
from cases.models import User
User.objects.create_user(
    email="reporter@example.com",
    password=getpass(),
    display_name="Demo Reporter",
    role=User.Role.REPORTER,
)
```

Verify browser login, report creation, assignment, comments, state transitions, the audit trail, reporter isolation, and data after restart. Check Model Serve after deployment. Save the Actions run and deployed commit for your interview.

Retain encrypted database backups off the instance and test restoration separately. Monitor disk, memory, application health, and certificate expiry. Schedule Django's `flushexpiredtokens` daily. The server tracks the active and previous image references in `release.env` and `previous-release.env`. Image recovery cannot reverse schema changes. Plan migration compatibility and database restoration separately. A shared EC2 instance is a single point of failure.
