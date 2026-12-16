variable "name" {
  description = "Server name, also used as a prefix for its firewall, key and volume."
  type        = string
}

variable "env" {
  description = "Environment label."
  type        = string
  default     = "prod"
}

variable "server_type" {
  description = "Hetzner server type (S4 D2: cax11, 2 ARM vCPU, 4 GB)."
  type        = string
  default     = "cax11"
}

variable "location" {
  description = "Hetzner location (S4 D2: fsn1)."
  type        = string
  default     = "fsn1"
}

variable "image" {
  description = "OS image (S4: Debian 13)."
  type        = string
  default     = "debian-13"
}

variable "volume_size_gb" {
  description = "Size of the database volume."
  type        = number
  default     = 20
}

variable "admin_user" {
  description = "The owner's admin login, with sudo."
  type        = string
  default     = "barata"
}

variable "admin_ssh_public_key" {
  description = "The owner's SSH public key."
  type        = string
}

variable "deploy_ssh_public_key" {
  description = "The release workflow's SSH public key; restricted to deploy.sh on the server."
  type        = string
}

variable "app_host" {
  description = "Public host name of the app, e.g. padel.example.com."
  type        = string
}

variable "https_source_ips" {
  description = "CIDRs allowed on 443 (Cloudflare's published ranges)."
  type        = list(string)
}

variable "docker_rollout" {
  description = "docker-rollout CLI plugin, pinned by version and SHA-256."
  type        = object({ version = string, sha256 = string })
  default = {
    version = "v0.14"
    sha256  = "cdeaba6ae9eee3b0b606286e585bbda6787283d801a6ad6d9b9d2bc347fda05b"
  }
}

variable "cosign" {
  description = "cosign release used by deploy.sh to verify image signatures, pinned by SHA-256."
  type        = object({ version = string, sha256_amd64 = string, sha256_arm64 = string })
  default = {
    version      = "v3.1.6"
    sha256_amd64 = "318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6"
    sha256_arm64 = "bbb2ebc765f483cf9fac42da8763dddc2b55b350ee12ea0c44a520a6d6d52334"
  }
}

variable "backup_on_calendar" {
  description = "systemd OnCalendar for the daily base backup (S4 §3.3)."
  type        = string
  default     = "*-*-* 03:30:00 UTC"
}

variable "deploy_script" {
  description = "Content of deploy/deploy.sh, installed as /srv/app/deploy.sh at first boot."
  type        = string
}
