# DNS and edge settings for the app's host name on Cloudflare (S4 D3): proxied records,
# Full (strict) TLS, and a token that only lets Caddy answer ACME DNS-01 challenges.

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }
}

resource "cloudflare_dns_record" "a" {
  zone_id = var.zone_id
  name    = var.app_host
  type    = "A"
  content = var.ipv4
  proxied = true
  ttl     = 1 # automatic, required for proxied records
  comment = "padel-coach-mgmt (OpenTofu)"
}

resource "cloudflare_dns_record" "aaaa" {
  zone_id = var.zone_id
  name    = var.app_host
  type    = "AAAA"
  content = var.ipv6
  proxied = true
  ttl     = 1
  comment = "padel-coach-mgmt (OpenTofu)"
}

# Zone-wide settings: this zone is expected to serve only HTTPS origins with valid certificates.
resource "cloudflare_zone_setting" "this" {
  for_each = {
    ssl              = "strict"
    always_use_https = "on"
    min_tls_version  = "1.2"
    tls_1_3          = "on"
    http3            = "on"
  }
  zone_id    = var.zone_id
  setting_id = each.key
  value      = each.value
}

data "cloudflare_api_token_permission_groups_list" "dns_write" {
  name = "DNS Write"
}

# Caddy's token: DNS edits on this zone only, for ACME DNS-01 (never port 80, S4 D3).
resource "cloudflare_api_token" "caddy_dns" {
  name = "padel-coach-mgmt caddy dns-01"
  policies = [{
    effect            = "allow"
    permission_groups = [{ id = one(data.cloudflare_api_token_permission_groups_list.dns_write.result).id }]
    resources         = jsonencode({ "com.cloudflare.api.account.zone.${var.zone_id}" = "*" })
  }]
}
