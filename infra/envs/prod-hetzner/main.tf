# Production on Hetzner (ADR-009, S4a). Applied only from main after the owner's approval
# (infra.yml, S4 D5). State: S3 with a lock file, encrypted with the bootstrap's KMS key (S4 D4).

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      version = "~> 1.71"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    grafana = {
      source  = "grafana/grafana"
      version = "~> 5.3"
    }
  }

  backend "s3" {
    bucket       = var.state_bucket
    key          = "prod-hetzner/terraform.tfstate"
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

# Tokens come from the environment: HCLOUD_TOKEN and CLOUDFLARE_API_TOKEN.
provider "hcloud" {}
provider "cloudflare" {}

# AWS itself (SES, S4 D16), with the CI role's OIDC credentials or the owner's profile.
provider "aws" {
  region = "eu-central-1"
}

# Grafana Cloud (S4 D13): the stack's URL with a service account token, plus the Synthetic
# Monitoring and Frontend Observability API tokens. Unused while enable_observability is false.
provider "grafana" {
  url                            = var.grafana_url
  auth                           = var.grafana_auth
  sm_url                         = var.grafana_sm_url
  sm_access_token                = var.grafana_sm_token
  frontend_o11y_api_access_token = var.grafana_cloud_token
}

# Hetzner Object Storage, through its S3 endpoint (S4 D11).
provider "aws" {
  alias                       = "objstore"
  region                      = var.backup_location
  access_key                  = var.objstore_access_key
  secret_key                  = var.objstore_secret_key
  skip_credentials_validation = true
  skip_requesting_account_id  = true
  skip_region_validation      = true
  skip_metadata_api_check     = true
  s3_use_path_style           = true
  endpoints {
    s3 = "https://${var.backup_location}.your-objectstorage.com"
  }
}

data "cloudflare_ip_ranges" "this" {}

module "server" {
  source                = "../../modules/hetzner-vps"
  name                  = "padel-prod"
  app_host              = var.app_host
  admin_user            = var.admin_user
  admin_ssh_public_key  = var.admin_ssh_public_key
  deploy_ssh_public_key = var.deploy_ssh_public_key
  https_source_ips      = concat(data.cloudflare_ip_ranges.this.ipv4_cidrs, data.cloudflare_ip_ranges.this.ipv6_cidrs)
  deploy_script         = file("${path.root}/../../../deploy/deploy.sh")
}

module "site" {
  source   = "../../modules/cloudflare-site"
  zone_id  = var.cloudflare_zone_id
  app_host = var.app_host
  ipv4     = module.server.ipv4
  ipv6     = module.server.ipv6
}

module "backups" {
  source      = "../../modules/backup-bucket"
  providers   = { aws = aws.objstore }
  bucket_name = var.backup_bucket
}

# S4b: observability and alerts (D13–D15), on once the Grafana Cloud stack exists.
module "observability" {
  count              = var.enable_observability ? 1 : 0
  source             = "../../modules/grafana-observability"
  app_host           = var.app_host
  stack_id           = var.grafana_stack_id
  telegram_bot_token = var.telegram_bot_token
  telegram_chat_id   = var.telegram_chat_id
}

# S4b: magic-link email through SES (D16), on once the sending domain is chosen.
module "email" {
  count   = var.enable_email ? 1 : 0
  source  = "../../modules/ses-email"
  domain  = var.app_host
  zone_id = var.cloudflare_zone_id
}
