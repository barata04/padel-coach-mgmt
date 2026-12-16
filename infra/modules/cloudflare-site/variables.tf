variable "zone_id" {
  description = "Cloudflare zone id of the app's domain."
  type        = string
}

variable "app_host" {
  description = "Public host name of the app, e.g. padel.example.com."
  type        = string
}

variable "ipv4" {
  description = "The origin server's IPv4 address."
  type        = string
}

variable "ipv6" {
  description = "The origin server's IPv6 address."
  type        = string
}
