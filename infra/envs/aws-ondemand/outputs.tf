output "url" {
  description = "The app's URL."
  value       = module.app.url
}

output "cluster" {
  description = "The ECS cluster."
  value       = module.app.cluster
}

output "services" {
  description = "The ECS services."
  value       = module.app.services
}

output "task_definitions" {
  description = "One-off task definitions: migrate and seed."
  value       = module.app.task_definitions
}

output "task_network" {
  description = "Network settings for one-off tasks."
  value       = module.app.task_network
}

output "api_log_group" {
  description = "Where the API prints the setup token."
  value       = module.app.api_log_group
}
