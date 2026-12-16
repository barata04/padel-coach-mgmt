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
