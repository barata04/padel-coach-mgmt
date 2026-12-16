# ECS on Fargate, ARM64 (ADR-009): the api service (2 tasks), the web service (1), and one-off
# task definitions for the migrate step and the demo seed (S7 D4), all from the same images.

resource "aws_ecs_cluster" "this" {
  name = var.name
}

resource "aws_cloudwatch_log_group" "this" {
  for_each          = toset(["api", "web", "migrate", "seed", "collector"])
  name              = "/${var.name}/${each.key}"
  retention_in_days = var.log_retention_days
}

data "aws_region" "current" {}

data "aws_iam_policy_document" "ecs_tasks" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Pulls images, writes logs and reads this stack's SSM parameters, nothing else.
resource "aws_iam_role" "execution" {
  name                 = "${var.name}-execution"
  assume_role_policy   = data.aws_iam_policy_document.ecs_tasks.json
  permissions_boundary = var.permissions_boundary_arn
}

data "aws_iam_policy_document" "execution" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [for g in aws_cloudwatch_log_group.this : "${g.arn}:*"]
  }
  statement {
    actions = ["ssm:GetParameters"]
    resources = concat(
      [for p in aws_ssm_parameter.secret : p.arn],
      [for p in aws_ssm_parameter.otel : p.arn],
    )
  }
}

resource "aws_iam_role_policy" "execution" {
  name   = "execution"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution.json
}

# The app itself calls no AWS API: its task role has no permissions.
resource "aws_iam_role" "task" {
  name                 = "${var.name}-task"
  assume_role_policy   = data.aws_iam_policy_document.ecs_tasks.json
  permissions_boundary = var.permissions_boundary_arn
}

locals {
  region = data.aws_region.current.region
  log = { for k, g in aws_cloudwatch_log_group.this : k => {
    logDriver = "awslogs"
    options = {
      awslogs-group         = g.name
      awslogs-region        = local.region
      awslogs-stream-prefix = k
    }
  } }
  secret_refs = [for k, p in aws_ssm_parameter.secret : { name = k, valueFrom = p.arn }]
  api_env = [
    { name = "APP_ORIGIN", value = "https://${var.host}" },
    { name = "APP_ENV", value = "aws-ondemand" },
    { name = "OTEL_SERVICE_VERSION", value = var.release_sha },
    { name = "SHUTDOWN_DRAIN_SECONDS", value = "4" },
    # The ALB appends the client's address to x-forwarded-for (no Cloudflare in front here).
    { name = "CLIENT_IP_HEADER", value = "x-forwarded-for" },
    { name = "LIVE_MAX_PER_IP", value = tostring(var.live_max_per_ip) },
  ]
  # Whether telemetry is on isn't secret, only the credentials are.
  telemetry = nonsensitive(var.otel != null)
  collector = {
    name      = "otel-collector"
    image     = var.collector_image
    essential = false
    command   = ["--config=env:COLLECTOR_CONFIG"]
    environment = [
      { name = "COLLECTOR_CONFIG", value = file("${path.module}/collector.yaml") },
      { name = "DEPLOYMENT_ENVIRONMENT", value = "aws-ondemand" },
    ]
    secrets          = [for k, p in aws_ssm_parameter.otel : { name = k, valueFrom = p.arn }]
    logConfiguration = local.log["collector"]
  }
  api_container = {
    name         = "api"
    image        = var.api_image
    essential    = true
    portMappings = [{ containerPort = 3000, protocol = "tcp" }]
    environment = concat(local.api_env, local.telemetry ? [
      { name = "OTEL_EXPORTER_OTLP_ENDPOINT", value = "http://localhost:4318" },
    ] : [])
    secrets          = local.secret_refs
    logConfiguration = local.log["api"]
    stopTimeout      = 15
  }
  one_off = {
    migrate = ["node", "dist/migrate.mjs"]
    seed    = ["node", "dist/seed-demo.mjs"]
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${var.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode(concat([local.api_container], local.telemetry ? [local.collector] : []))
}

resource "aws_ecs_task_definition" "one_off" {
  for_each                 = local.one_off
  family                   = "${var.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name             = each.key
    image            = var.api_image
    essential        = true
    command          = each.value
    environment      = local.api_env
    secrets          = local.secret_refs
    logConfiguration = local.log[each.key]
  }])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${var.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name             = "web"
    image            = var.web_image
    essential        = true
    portMappings     = [{ containerPort = 8080, protocol = "tcp" }]
    logConfiguration = local.log["web"]
  }])
}

resource "aws_ecs_service" "this" {
  for_each = {
    api = { task = aws_ecs_task_definition.api.arn, count = var.api_count, port = 3000, tg = aws_lb_target_group.api.arn }
    web = { task = aws_ecs_task_definition.web.arn, count = var.web_count, port = 8080, tg = aws_lb_target_group.web.arn }
  }
  name            = each.key
  cluster         = aws_ecs_cluster.this.id
  task_definition = each.value.task
  desired_count   = each.value.count
  launch_type     = "FARGATE"
  # The workflow runs the migrate task first, then waits for the services to be stable (S7 §2).
  wait_for_steady_state             = false
  health_check_grace_period_seconds = 60
  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = true
  }
  load_balancer {
    target_group_arn = each.value.tg
    container_name   = each.key
    container_port   = each.value.port
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  depends_on = [aws_lb_listener.https, aws_lb_listener_rule.api]
}
