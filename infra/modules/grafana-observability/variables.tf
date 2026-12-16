variable "app_host" {
  description = "The app's host name, e.g. padel.example.com."
  type        = string
}

variable "stack_id" {
  description = "The Grafana Cloud stack's numeric id (for the Faro app)."
  type        = number
}

variable "prometheus_datasource_uid" {
  description = "The stack's Prometheus (Mimir) data source uid."
  type        = string
  default     = "grafanacloud-prom"
}

variable "probe_names" {
  description = "Synthetic Monitoring probes for the uptime check (D15: two in the EU)."
  type        = list(string)
  default     = ["Frankfurt", "Paris"]
}

variable "telegram_bot_token" {
  description = "The alert bot's token, from BotFather."
  type        = string
  sensitive   = true
}

variable "telegram_chat_id" {
  description = "The chat that receives alerts."
  type        = string
  sensitive   = true
}
