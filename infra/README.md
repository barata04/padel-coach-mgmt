# Infrastructure (OpenTofu)

Reusable modules live in `modules/`, and environments in `envs/` (ADR-009, ADR-010):

- `bootstrap/`: the state bucket, its KMS key, the GitHub OIDC roles, and (S7) the on-demand role, its permissions boundary and the budget. Applied once from the owner's machine.
- `envs/prod-hetzner/`: production (S4). Planned on pull requests, applied by `infra.yml` after approval.
- `envs/aws-ondemand/`: the on-demand AWS copy (S7), using `modules/aws-app`. Planned on pull requests; created and destroyed only by `aws-ondemand.yml`.

See `docs/runbook.md` for setup and everyday use.
