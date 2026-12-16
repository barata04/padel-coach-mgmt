variable "domain" {
  description = "The sending domain, e.g. padel.example.com (its zone is on Cloudflare)."
  type        = string
}

variable "zone_id" {
  description = "The Cloudflare zone that holds the domain."
  type        = string
}

variable "from_local_part" {
  description = "The only sender address's local part."
  type        = string
  default     = "no-reply"
}
