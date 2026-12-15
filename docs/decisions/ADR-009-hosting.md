# ADR-009: Hosting
Status: Accepted
Date: 2026-12-15

## Context
The owner wants infrastructure that is cheap to run month to month, yet demonstrates both lean self-hosting and managed-cloud IaC skills. Monthly cost matters. The app is stateless API + PostgreSQL (ADR-002/006), with long-lived SSE connections (ADR-007).

## Options considered
1. Docker Compose on a single VPS (~€10–15/month)
2. Managed cloud production: AWS ECS Fargate + ALB + RDS (~$60–100/month). GCP Cloud Run was rejected because long-lived SSE connections cancel out scale-to-zero.
3. Kubernetes (k3s): not requested; out of scope for now.

## Decision: split model

### Production: Hetzner Cloud VPS, Docker Compose
- One VPS in an EU location (Nuremberg/Falkenstein/Helsinki). Size: 2 vCPU / 4 GB to start.
- **Prefer ARM64** (CAX line) if available, since it matches AWS Graviton (below); otherwise x86. **All container images are built multi-arch (linux/amd64 + linux/arm64).**
- Services in Compose: reverse proxy (TLS, HTTP/2, SSE-friendly config), `api`, `web` (static files), `postgres`, optional `worker` (pg-boss) later.
- Postgres runs on the VPS, with automated off-site backups to object storage and a **restore procedure that is tested regularly** (see ADR-010).
- DNS and edge: Cloudflare (free tier). The proxy must not buffer SSE, and heartbeats stay below the edge idle timeout.
- Provisioned entirely with OpenTofu (server, firewall, SSH keys, DNS). No click-ops.

### On-demand: AWS environment as code
- A complete AWS stack in OpenTofu: VPC (no NAT gateway: public subnets with tight security groups, or VPC endpoints), ECS Fargate (Graviton/ARM64), ALB + ACM, RDS PostgreSQL (smallest Graviton class, single-AZ), Route 53 subdomain, CloudWatch.
- **Created and destroyed by a CI workflow** (manual `workflow_dispatch`) for demos, interviews and load tests. It is not used for production.
- Guardrails: AWS Budgets alert, mandatory resource tags, an automatic teardown after N hours (scheduled workflow), and an IAM role assumed via GitHub OIDC (no long-lived keys).
- It deploys the **same container images** as production. Only the infrastructure differs.

### Optional, later: homelab staging
- Staging on the owner's homelab behind a Cloudflare Tunnel. Not required for v1.

## Consequences
- Production cost stays around €10–15/month. Hetzner has raised prices several times in 2026, so re-check before ordering and keep the IaC provider-agnostic where it's cheap to do so.
- Single-VPS production is a single point of failure. That's acceptable for a personal/showcase app; the offline-first scorer (ADR-004) tolerates server downtime.
- Multi-arch builds and twin IaC targets add CI complexity. That is deliberate showcase value.
- Kubernetes is explicitly deferred.
