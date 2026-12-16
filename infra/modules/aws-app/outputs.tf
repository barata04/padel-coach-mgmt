output "url" {
  description = "The app's URL."
  value       = "https://${var.host}"
}

output "cluster" {
  description = "The ECS cluster's name, for run-task and wait services-stable."
  value       = aws_ecs_cluster.this.name
}

output "services" {
  description = "The ECS service names."
  value       = [for s in aws_ecs_service.this : s.name]
}

output "task_definitions" {
  description = "The one-off task definitions (migrate, seed) by name."
  value       = { for k, t in aws_ecs_task_definition.one_off : k => t.arn }
}

output "task_network" {
  description = "Subnets and security group for one-off tasks (awsvpc, public IP)."
  value = {
    subnets         = aws_subnet.public[*].id
    security_groups = [aws_security_group.tasks.id]
  }
}

output "api_log_group" {
  description = "The API's log group; the setup token is printed there (S3 D2)."
  value       = aws_cloudwatch_log_group.this["api"].name
}
