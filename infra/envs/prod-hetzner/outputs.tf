output "server_ipv4" {
  description = "For the owner's SSH config and the runbook."
  value       = module.server.ipv4
}

output "caddy_dns_token" {
  description = "CF_API_TOKEN for deploy/secrets/prod.env.sops (runbook: first deploy)."
  value       = module.site.caddy_dns_token
  sensitive   = true
}

output "backup_bucket" {
  description = "For WALG_S3_PREFIX=s3://<bucket>/pg in the secrets."
  value       = module.backups.bucket
}

output "faro_url" {
  description = "FARO_URL for the secrets (S4 D14); empty until observability is on."
  value       = one(module.observability[*].faro_url)
}

output "ses_smtp_host" {
  description = "SMTP_HOST for the secrets; empty until email is on."
  value       = one(module.email[*].smtp_host)
}

output "ses_from_address" {
  description = "MAIL_FROM for the secrets."
  value       = one(module.email[*].from_address)
}

output "ses_smtp_user" {
  description = "SMTP_USER for the secrets."
  value       = one(module.email[*].smtp_user)
}

output "ses_smtp_password" {
  description = "SMTP_PASSWORD for the secrets."
  value       = one(module.email[*].smtp_password)
  sensitive   = true
}
