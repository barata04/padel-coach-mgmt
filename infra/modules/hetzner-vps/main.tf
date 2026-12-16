# The production server (S4 D2): an ARM64 Hetzner Cloud server, a separate Volume for the
# database, and a firewall that accepts HTTPS only from Cloudflare (S4 §3.1).

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      version = "~> 1.71"
    }
  }
}

locals {
  labels = { project = "padel-coach-mgmt", env = var.env, managed_by = "opentofu" }
}

resource "hcloud_ssh_key" "admin" {
  name       = "${var.name}-admin"
  public_key = var.admin_ssh_public_key
  labels     = local.labels
}

resource "hcloud_firewall" "this" {
  name   = var.name
  labels = local.labels

  rule {
    description = "HTTPS from Cloudflare only"
    direction   = "in"
    protocol    = "tcp"
    port        = "443"
    source_ips  = var.https_source_ips
  }

  # Open to all: GitHub's runner addresses change (S4 D7). Keys only, rate-limited on the host.
  rule {
    description = "SSH"
    direction   = "in"
    protocol    = "tcp"
    port        = "22"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }

  rule {
    description = "ICMP"
    direction   = "in"
    protocol    = "icmp"
    source_ips  = ["0.0.0.0/0", "::/0"]
  }
}

# The database lives here, apart from the server, so the server can be rebuilt (runbook).
resource "hcloud_volume" "pgdata" {
  name     = "${var.name}-pgdata"
  size     = var.volume_size_gb
  location = var.location
  format   = "ext4"
  labels   = local.labels

  lifecycle {
    prevent_destroy = true
  }
}

resource "hcloud_server" "this" {
  name         = var.name
  server_type  = var.server_type
  location     = var.location
  image        = var.image
  ssh_keys     = [hcloud_ssh_key.admin.id]
  firewall_ids = [hcloud_firewall.this.id]
  backups      = false # WAL-G backs up the data that matters (ADR-010 §6).
  labels       = local.labels

  public_net {
    ipv4_enabled = true
    ipv6_enabled = true
  }

  user_data = templatefile("${path.module}/cloud-init.yaml.tftpl", {
    admin_user            = var.admin_user
    admin_ssh_public_key  = var.admin_ssh_public_key
    deploy_ssh_public_key = var.deploy_ssh_public_key
    volume_id             = hcloud_volume.pgdata.id
    app_host              = var.app_host
    trusted_proxies       = join(" ", var.https_source_ips)
    rollout_version       = var.docker_rollout.version
    rollout_sha256        = var.docker_rollout.sha256
    cosign_version        = var.cosign.version
    cosign_sha256_amd64   = var.cosign.sha256_amd64
    cosign_sha256_arm64   = var.cosign.sha256_arm64
    backup_on_calendar    = var.backup_on_calendar
    deploy_script_b64     = base64encode(var.deploy_script)
  })

  lifecycle {
    # A changed cloud-init would replace the server. Rebuilding is a deliberate runbook step
    # (`tofu apply -replace=...`), never a side effect of an edit.
    ignore_changes = [user_data, image, ssh_keys]
  }
}

resource "hcloud_volume_attachment" "pgdata" {
  volume_id = hcloud_volume.pgdata.id
  server_id = hcloud_server.this.id
  automount = false # cloud-init mounts it by id and waits for it (no writes to the root disk).
}
