output "caddy_dns_token" {
  description = "Put into deploy/secrets/prod.env.sops as CF_API_TOKEN (runbook)."
  value       = cloudflare_api_token.caddy_dns.value
  sensitive   = true
}
