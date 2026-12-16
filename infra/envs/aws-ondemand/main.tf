# The on-demand AWS copy of the app (ADR-009, S7). Created and destroyed only by
# .github/workflows/aws-ondemand.yml; one stack at a time, one state key (S7 D8). It runs the
# images production runs, on a fresh database seeded with invented data (S7 D5).

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }

  backend "s3" {
    bucket       = var.state_bucket
    key          = "aws-ondemand/terraform.tfstate"
    region       = "eu-central-1"
    use_lockfile = true
    encrypt      = true
  }

  encryption {
    key_provider "aws_kms" "state" {
      kms_key_id = var.state_kms_key
      region     = "eu-central-1"
      key_spec   = "AES_256"
    }
    method "aes_gcm" "state" {
      keys = key_provider.aws_kms.state
    }
    state {
      method   = method.aes_gcm.state
      enforced = true
    }
    plan {
      method   = method.aes_gcm.state
      enforced = true
    }
  }
}

# Every resource carries the tags the teardown and the leftover check look for (S7 §3, D9).
provider "aws" {
  region = "eu-central-1"
  default_tags {
    tags = {
      project    = "padel-coach-mgmt"
      env        = "aws-ondemand"
      expires_at = var.expires_at
      created_by = var.created_by
      managed_by = "opentofu"
    }
  }
}

# CLOUDFLARE_API_TOKEN comes from the environment: it may edit the zone's DNS only.
provider "cloudflare" {}

locals {
  subdomain = "aws.${var.domain}"
  host      = "app.${local.subdomain}"
}

# The aws.<domain> zone lives and dies with the stack, its delegation included (S7 D2).
resource "aws_route53_zone" "this" {
  name          = local.subdomain
  comment       = "padel-coach-mgmt on-demand stack"
  force_destroy = true
}

resource "cloudflare_dns_record" "delegation" {
  count   = 4
  zone_id = var.cloudflare_zone_id
  name    = local.subdomain
  type    = "NS"
  content = aws_route53_zone.this.name_servers[count.index]
  ttl     = 300
  comment = "padel-coach-mgmt aws-ondemand (OpenTofu)"
}

module "app" {
  source = "../../modules/aws-app"

  host                     = local.host
  zone_id                  = aws_route53_zone.this.zone_id
  api_image                = var.api_image
  web_image                = var.web_image
  release_sha              = var.release_sha
  owner_email              = var.owner_email
  permissions_boundary_arn = var.permissions_boundary_arn
  live_max_per_ip          = var.live_max_per_ip
  otel                     = var.otel

  depends_on = [cloudflare_dns_record.delegation]
}
