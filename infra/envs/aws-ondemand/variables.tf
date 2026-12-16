# Early-evaluated by the backend and encryption blocks: from CI's GitHub variables.
variable "state_bucket" {
  description = "State bucket created by infra/bootstrap."
  type        = string
}

variable "state_kms_key" {
  description = "KMS key ARN created by infra/bootstrap, for state encryption."
  type        = string
}

variable "domain" {
  description = "The Cloudflare zone's domain; the app runs at app.aws.<domain> (S7 D2)."
  type        = string
}

variable "cloudflare_zone_id" {
  description = "Cloudflare zone id of the domain, for the NS delegation records."
  type        = string
}

variable "api_image" {
  description = "The api image pinned by digest, after its signature was verified (S7 D11)."
  type        = string
}

variable "web_image" {
  description = "The web image pinned by digest, after its signature was verified."
  type        = string
}

variable "release_sha" {
  description = "The commit the images were built from."
  type        = string
}

variable "owner_email" {
  description = "The owner account's email, from the aws-ondemand Environment's secrets."
  type        = string
  sensitive   = true
}

variable "expires_at" {
  description = "RFC 3339 time after which the scheduled teardown destroys the stack (S7 D7)."
  type        = string
  validation {
    condition     = can(formatdate("YYYY", var.expires_at))
    error_message = "expires_at must be an RFC 3339 time."
  }
}

variable "created_by" {
  description = "The workflow run that created or last updated the stack."
  type        = string
}

variable "permissions_boundary_arn" {
  description = "The boundary every role in the stack must carry (created by infra/bootstrap)."
  type        = string
}

variable "live_max_per_ip" {
  description = "Live streams per client address and API task; the workflow raises it for load tests."
  type        = number
  default     = 20
}

variable "otel" {
  description = "Grafana Cloud OTLP endpoint and credentials; null leaves telemetry off."
  type = object({
    endpoint = string
    user     = string
    token    = string
  })
  default   = null
  sensitive = true
}
