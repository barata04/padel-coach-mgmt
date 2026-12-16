output "ipv4" {
  description = "The server's public IPv4 address."
  value       = hcloud_server.this.ipv4_address
}

output "ipv6" {
  description = "The server's public IPv6 address."
  value       = hcloud_server.this.ipv6_address
}

output "volume_id" {
  description = "The database volume's id."
  value       = hcloud_volume.pgdata.id
}
