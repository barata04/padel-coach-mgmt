variable "name" {
  description = "Prefix for every resource name, e.g. padel-ondemand."
  type        = string
  default     = "padel-ondemand"
}

variable "host" {
  description = "The app's host name, e.g. app.aws.example.com (web and /api on one host, ADR-025)."
  type        = string
}

variable "zone_id" {
  description = "Route 53 zone that holds the host name and the certificate's validation records."
  type        = string
}

variable "api_image" {
  description = "The api image, pinned by digest (ghcr.io/...@sha256:...)."
  type        = string
}

variable "web_image" {
  description = "The web image, pinned by digest."
  type        = string
}

variable "release_sha" {
  description = "The commit the images were built from, reported as service.version."
  type        = string
}

variable "owner_email" {
  description = "The single owner account (S3 D9)."
  type        = string
  sensitive   = true
}

variable "api_count" {
  description = "API tasks; two show that the API is stateless (S7 D3)."
  type        = number
  default     = 2
}

variable "web_count" {
  description = "Web tasks."
  type        = number
  default     = 1
}

variable "live_max_per_ip" {
  description = "Live streams per client address and API task (S5 D7); raised for a load test from one runner."
  type        = number
  default     = 20
}

variable "db_instance_class" {
  description = "RDS instance class (S7 D3)."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_storage_gb" {
  description = "RDS storage in GB (gp3)."
  type        = number
  default     = 20
}

variable "permissions_boundary_arn" {
  description = "Permissions boundary for the task roles this module creates (S7 §3, IAM)."
  type        = string
  default     = null
}

variable "otel" {
  description = "Grafana Cloud OTLP endpoint and credentials for the collector sidecar; null turns telemetry off."
  type = object({
    endpoint = string
    user     = string
    token    = string
  })
  default   = null
  sensitive = true
}

variable "collector_image" {
  description = "The OpenTelemetry Collector image for the sidecar, at a pinned version."
  type        = string
  default     = "otel/opentelemetry-collector-contrib:0.141.0"
}

variable "log_retention_days" {
  description = "CloudWatch log retention."
  type        = number
  default     = 3
}
