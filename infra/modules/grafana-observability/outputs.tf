output "faro_url" {
  description = "FARO_URL for the proxy (deploy/secrets/prod.env.sops), served in /config.json."
  value       = grafana_frontend_o11y_app.web.collector_endpoint
}

output "dashboard_url" {
  description = "Where the dashboard lives, relative to the stack's URL."
  value       = "/d/${jsondecode(grafana_dashboard.padel.config_json).uid}"
}
