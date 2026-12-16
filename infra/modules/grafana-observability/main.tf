# Grafana Cloud as code (S4 §3.5, D13–D15): the uptime check, alert rules, the Telegram contact
# point, the dashboard and the Faro app. Nothing here is built in Grafana's UI.

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    grafana = {
      source  = "grafana/grafana"
      version = "~> 5.3"
    }
  }
}

locals {
  app_url = "https://${var.app_host}"
  # PromQL over the metrics as Grafana Cloud stores OTLP: dots become underscores, units and
  # _total are suffixed, and service.name becomes the job label.
  api = "job=\"padel-api\""
}

# Uptime (D15): /api/healthz every minute from two EU probes.
data "grafana_synthetic_monitoring_probes" "all" {}

resource "grafana_synthetic_monitoring_check" "healthz" {
  job       = "padel-api-healthz"
  target    = "${local.app_url}/api/healthz"
  enabled   = true
  frequency = 60000
  timeout   = 10000
  probes    = [for name in var.probe_names : data.grafana_synthetic_monitoring_probes.all.probes[name]]
  labels    = { app = "padel-coach-mgmt" }
  settings {
    http {
      method             = "GET"
      valid_status_codes = [200]
      fail_if_not_ssl    = true
    }
  }
}

resource "grafana_folder" "padel" {
  title = "Padel Coach Mgmt"
}

resource "grafana_apps_notifications_receiver_v1beta1" "telegram" {
  metadata {
    uid = "padel-telegram"
  }
  spec {
    title = "padel-telegram"
    telegram_v1 {
      uid        = "padel-telegram-0"
      token      = var.telegram_bot_token
      chat_id    = var.telegram_chat_id
      parse_mode = "HTML"
    }
  }
}

# The stack serves only this app, so every alert goes to Telegram, resolutions included.
resource "grafana_notification_policy" "root" {
  contact_point   = grafana_apps_notifications_receiver_v1beta1.telegram.spec.title
  group_by        = ["alertname"]
  group_wait      = "30s"
  group_interval  = "5m"
  repeat_interval = "4h"
}

locals {
  # name => PromQL, threshold (alert when the value is above it), how long, what to do on no data.
  rules = {
    "App down" = {
      # Every probe failed for three minutes (D15).
      expr     = "max(max_over_time(probe_success{job=\"padel-api-healthz\"}[3m])) < bool 1"
      above    = 0
      for      = "0s"
      no_data  = "Alerting"
      summary  = "${local.app_url}/api/healthz has failed from every probe for 3 minutes."
      runbook  = "docs/runbook.md §2 (the app is down)"
      severity = "critical"
      lookback = 600
    }
    "API 5xx rate" = {
      expr     = "sum(rate(http_server_request_duration_seconds_count{${local.api},http_response_status_code=~\"5..\"}[5m])) / clamp_min(sum(rate(http_server_request_duration_seconds_count{${local.api}}[5m])), 1e-9)"
      above    = 0.05
      for      = "5m"
      no_data  = "OK"
      summary  = "More than 5 % of API requests failed with a 5xx for 5 minutes."
      runbook  = "docs/runbook.md §2 (errors)"
      severity = "warning"
      lookback = 600
    }
    "Jobs backing up" = {
      # Summaries are recomputed per match (S6 D7); a growing queue means the workers are stuck.
      expr     = "max(padel_jobs_queued)"
      above    = 50
      for      = "15m"
      no_data  = "OK"
      summary  = "More than 50 summary jobs have been waiting for 15 minutes."
      runbook  = "docs/runbook.md §2 (jobs)"
      severity = "warning"
      lookback = 600
    }
    "Backup missing" = {
      # deploy/postgres/bin/backup-push reports each success; nothing for 26 hours is a failure.
      expr     = "(time() - max(max_over_time(padel_backup_last_success_seconds[27h]))) or on() vector(1e9)"
      above    = 26 * 3600
      for      = "0s"
      no_data  = "Alerting"
      summary  = "No successful base backup in the last 26 hours."
      runbook  = "docs/runbook.md §3 (backups)"
      severity = "critical"
      lookback = 27 * 3600
    }
    "Disk above 80 %" = {
      expr     = "max(system_filesystem_utilization_ratio)"
      above    = 0.8
      for      = "15m"
      no_data  = "OK"
      summary  = "A filesystem on the server is more than 80 % full."
      runbook  = "docs/runbook.md §2 (disk)"
      severity = "warning"
      lookback = 600
    }
  }
}

resource "grafana_rule_group" "padel" {
  name             = "padel"
  folder_uid       = grafana_folder.padel.uid
  interval_seconds = 60

  dynamic "rule" {
    for_each = local.rules
    content {
      name           = rule.key
      condition      = "B"
      for            = rule.value.for
      no_data_state  = rule.value.no_data
      exec_err_state = "Alerting"
      labels         = { severity = rule.value.severity }
      annotations = {
        summary = rule.value.summary
        runbook = rule.value.runbook
      }

      data {
        ref_id         = "A"
        datasource_uid = var.prometheus_datasource_uid
        relative_time_range {
          from = rule.value.lookback
          to   = 0
        }
        model = jsonencode({ refId = "A", expr = rule.value.expr, instant = true, range = false })
      }

      data {
        ref_id         = "B"
        datasource_uid = "__expr__"
        relative_time_range {
          from = 0
          to   = 0
        }
        model = jsonencode({
          refId      = "B"
          type       = "threshold"
          expression = "A"
          conditions = [{ evaluator = { type = "gt", params = [rule.value.above] } }]
        })
      }
    }
  }
}

# The ADR-010 dashboard: requests, latency, sync batches, Postgres, host, backups.
locals {
  panels = [
    { title = "API requests / s", unit = "reqps", expr = "sum by (http_route) (rate(http_server_request_duration_seconds_count{${local.api}}[5m]))" },
    { title = "API latency p95", unit = "s", expr = "histogram_quantile(0.95, sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket{${local.api}}[5m])))" },
    { title = "API 5xx / s", unit = "reqps", expr = "sum(rate(http_server_request_duration_seconds_count{${local.api},http_response_status_code=~\"5..\"}[5m]))" },
    { title = "Sync request latency p95", unit = "s", expr = "histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{${local.api},http_route=~\".*/events\"}[5m])))" },
    { title = "Events ingested / s", unit = "short", expr = "sum by (status) (rate(padel_sync_events_total[5m]))" },
    { title = "Events per batch (p50, p95)", unit = "short", expr = "histogram_quantile(0.5, sum by (le) (rate(padel_sync_batch_events_bucket[15m]))) or histogram_quantile(0.95, sum by (le) (rate(padel_sync_batch_events_bucket[15m])))" },
    { title = "Live streams open (S5)", unit = "short", expr = "sum by (kind) (padel_live_streams)" },
    { title = "Live messages / s", unit = "short", expr = "sum by (kind) (rate(padel_live_messages_total[5m]))" },
    { title = "Events replayed per reconnect (p95)", unit = "short", expr = "histogram_quantile(0.95, sum by (le) (rate(padel_live_replayed_bucket[15m])))" },
    { title = "Live listener reconnects", unit = "short", expr = "sum(increase(padel_live_listener_reconnects_total[1h]))" },
    { title = "Jobs waiting (S6)", unit = "short", expr = "max by (queue) (padel_jobs_queued)" },
    { title = "Job run time p95", unit = "s", expr = "histogram_quantile(0.95, sum by (le, queue) (rate(padel_jobs_duration_seconds_bucket[15m])))" },
    { title = "Failed job attempts", unit = "short", expr = "sum by (queue) (increase(padel_jobs_failures_total[1h]))" },
    { title = "Postgres connections", unit = "short", expr = "sum(postgresql_backends)" },
    { title = "Postgres database size", unit = "bytes", expr = "sum(postgresql_db_size_bytes)" },
    { title = "Host CPU", unit = "percentunit", expr = "1 - avg(rate(system_cpu_time_seconds_total{state=\"idle\"}[5m]))" },
    { title = "Host memory used", unit = "bytes", expr = "sum(system_memory_usage_bytes{state=\"used\"})" },
    { title = "Disk used", unit = "percentunit", expr = "max by (mountpoint) (system_filesystem_utilization_ratio)" },
    { title = "Hours since the last backup", unit = "h", expr = "(time() - max(max_over_time(padel_backup_last_success_seconds[27h]))) / 3600" },
  ]
}

resource "grafana_dashboard" "padel" {
  folder = grafana_folder.padel.uid
  config_json = jsonencode({
    title         = "Padel Coach Mgmt"
    uid           = "padel-coach-mgmt"
    timezone      = "browser"
    schemaVersion = 39
    time          = { from = "now-24h", to = "now" }
    panels = [for i, p in local.panels : {
      id          = i + 1
      type        = "timeseries"
      title       = p.title
      datasource  = { type = "prometheus", uid = var.prometheus_datasource_uid }
      gridPos     = { x = (i % 3) * 8, y = floor(i / 3) * 8, w = 8, h = 8 }
      fieldConfig = { defaults = { unit = p.unit }, overrides = [] }
      targets     = [{ refId = "A", expr = p.expr, datasource = { type = "prometheus", uid = var.prometheus_datasource_uid } }]
    }]
  })
}

# Faro (D14): errors and web vitals from the web app, accepted only from its origin.
resource "grafana_frontend_o11y_app" "web" {
  stack_id             = var.stack_id
  name                 = "padel-web"
  allowed_origins      = [local.app_url]
  extra_log_attributes = {}
  settings             = {}
}
