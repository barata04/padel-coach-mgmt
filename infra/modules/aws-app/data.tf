# The stack's own database: fresh, seeded with invented data, never production's (S7 D5).
# Secrets are generated per stack and kept in SSM SecureString parameters (S7 D6).

resource "random_password" "db" {
  length  = 32
  special = false
}

resource "random_password" "auth_secret" {
  length  = 48
  special = false
}

resource "aws_db_subnet_group" "this" {
  name       = var.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_parameter_group" "this" {
  name   = var.name
  family = "postgres18"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

resource "aws_db_instance" "this" {
  identifier                 = var.name
  engine                     = "postgres"
  engine_version             = "18"
  instance_class             = var.db_instance_class
  allocated_storage          = var.db_storage_gb
  storage_type               = "gp3"
  storage_encrypted          = true
  db_name                    = "padel"
  username                   = "padel"
  password                   = random_password.db.result
  db_subnet_group_name       = aws_db_subnet_group.this.name
  parameter_group_name       = aws_db_parameter_group.this.name
  vpc_security_group_ids     = [aws_security_group.db.id]
  publicly_accessible        = false
  multi_az                   = false
  backup_retention_period    = 1
  skip_final_snapshot        = true
  deletion_protection        = false
  delete_automated_backups   = true
  apply_immediately          = true
  auto_minor_version_upgrade = true
}

locals {
  # TLS to RDS inside the VPC; the RDS CA isn't in the image, so the certificate isn't verified.
  database_url = "postgres://padel:${random_password.db.result}@${aws_db_instance.this.address}:5432/padel?sslmode=no-verify"
  secrets = {
    DATABASE_URL       = local.database_url
    BETTER_AUTH_SECRET = random_password.auth_secret.result
    OWNER_EMAIL        = var.owner_email
  }
}

resource "aws_ssm_parameter" "secret" {
  for_each = nonsensitive(toset(keys(local.secrets)))
  name     = "/${var.name}/${each.key}"
  type     = "SecureString"
  value    = local.secrets[each.key]
}

resource "aws_ssm_parameter" "otel" {
  for_each = local.telemetry ? toset(["GRAFANA_OTLP_ENDPOINT", "GRAFANA_OTLP_USER", "GRAFANA_OTLP_TOKEN"]) : toset([])
  name     = "/${var.name}/${each.key}"
  type     = "SecureString"
  value = {
    GRAFANA_OTLP_ENDPOINT = var.otel.endpoint
    GRAFANA_OTLP_USER     = var.otel.user
    GRAFANA_OTLP_TOKEN    = var.otel.token
  }[each.key]
}
