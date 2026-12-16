# Early-evaluated by the backend and encryption blocks: from CI's GitHub variables.
variable "state_bucket" {
  description = "State bucket created by infra/bootstrap."
  type        = string
}

variable "state_kms_key" {
  description = "KMS key ARN created by infra/bootstrap, for state encryption."
  type        = string
}

variable "app_host" {
  description = "Public host name of the app, e.g. padel.example.com (S4 §5)."
  type        = string
}

variable "cloudflare_zone_id" {
  description = "Cloudflare zone id of the app's domain."
  type        = string
}

variable "admin_user" {
  description = "The owner's admin login on the server."
  type        = string
  default     = "barata"
}

variable "admin_ssh_public_key" {
  description = "The owner's SSH public key."
  type        = string
}

variable "deploy_ssh_public_key" {
  description = "Public half of the release workflow's SSH key (secret DEPLOY_SSH_KEY)."
  type        = string
}

variable "backup_location" {
  description = "Hetzner Object Storage location for backups (S4 D11: hel1)."
  type        = string
  default     = "hel1"
}

variable "backup_bucket" {
  description = "WAL-G bucket name."
  type        = string
}

variable "objstore_access_key" {
  description = "Hetzner Object Storage access key (S3 credentials from the console)."
  type        = string
  sensitive   = true
}

variable "objstore_secret_key" {
  description = "Hetzner Object Storage secret key."
  type        = string
  sensitive   = true
}

# S4b (S4 §5 item 6). Both parts stay off until their accounts exist.
variable "enable_observability" {
  description = "Create the Grafana Cloud checks, alerts, dashboard and Faro app."
  type        = bool
  default     = false
}

variable "enable_email" {
  description = "Create the SES sending domain and SMTP credentials for magic links."
  type        = bool
  default     = false
}

variable "grafana_url" {
  description = "The Grafana Cloud stack's URL, e.g. https://padel.grafana.net."
  type        = string
  default     = ""
}

variable "grafana_stack_id" {
  description = "The Grafana Cloud stack's numeric id."
  type        = number
  default     = 0
}

variable "grafana_sm_url" {
  description = "The Synthetic Monitoring API URL for the stack's region."
  type        = string
  default     = ""
}

variable "grafana_auth" {
  description = "A Grafana service account token (Admin) for the stack."
  type        = string
  default     = ""
  sensitive   = true
}

variable "grafana_sm_token" {
  description = "The Synthetic Monitoring access token."
  type        = string
  default     = ""
  sensitive   = true
}

variable "grafana_cloud_token" {
  description = "A Grafana Cloud access policy token with the Frontend Observability scopes."
  type        = string
  default     = ""
  sensitive   = true
}

variable "telegram_bot_token" {
  description = "The alert bot's token, from BotFather."
  type        = string
  default     = ""
  sensitive   = true
}

variable "telegram_chat_id" {
  description = "The chat that receives alerts."
  type        = string
  default     = ""
  sensitive   = true
}
