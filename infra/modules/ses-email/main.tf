# Amazon SES for magic links (S4 §3.6, D16): a verified sending domain with DKIM, a custom
# MAIL FROM subdomain with SPF, DMARC, and an IAM user that can only send as one address.
# SES starts in its sandbox: production access is a one-time request (runbook §1).

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }
}

data "aws_region" "current" {}

locals {
  from_address = "${var.from_local_part}@${var.domain}"
  mail_from    = "mail.${var.domain}"
}

resource "aws_sesv2_email_identity" "domain" {
  email_identity = var.domain
}

resource "aws_sesv2_email_identity_mail_from_attributes" "domain" {
  email_identity         = aws_sesv2_email_identity.domain.email_identity
  mail_from_domain       = local.mail_from
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

# Easy DKIM always issues three tokens.
resource "cloudflare_dns_record" "dkim" {
  count   = 3
  zone_id = var.zone_id
  name    = "${aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens[count.index]}._domainkey.${var.domain}"
  type    = "CNAME"
  content = "${aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"
  proxied = false
  ttl     = 3600
  comment = "SES DKIM (OpenTofu)"
}

resource "cloudflare_dns_record" "mail_from_mx" {
  zone_id  = var.zone_id
  name     = local.mail_from
  type     = "MX"
  content  = "feedback-smtp.${data.aws_region.current.region}.amazonses.com"
  priority = 10
  ttl      = 3600
  comment  = "SES MAIL FROM (OpenTofu)"
}

resource "cloudflare_dns_record" "mail_from_spf" {
  zone_id = var.zone_id
  name    = local.mail_from
  type    = "TXT"
  content = "\"v=spf1 include:amazonses.com -all\""
  ttl     = 3600
  comment = "SES SPF (OpenTofu)"
}

resource "cloudflare_dns_record" "dmarc" {
  zone_id = var.zone_id
  name    = "_dmarc.${var.domain}"
  type    = "TXT"
  content = "\"v=DMARC1; p=quarantine; adkim=s; aspf=r\""
  ttl     = 3600
  comment = "DMARC (OpenTofu)"
}

# The API's SMTP credentials: sending only, only from the one address.
resource "aws_iam_user" "smtp" {
  name = "padel-ses-smtp"
}

data "aws_iam_policy_document" "send" {
  statement {
    actions   = ["ses:SendRawEmail", "ses:SendEmail"]
    resources = [aws_sesv2_email_identity.domain.arn]
    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [local.from_address]
    }
  }
}

resource "aws_iam_user_policy" "send" {
  name   = "send-as-${var.from_local_part}"
  user   = aws_iam_user.smtp.name
  policy = data.aws_iam_policy_document.send.json
}

resource "aws_iam_access_key" "smtp" {
  user = aws_iam_user.smtp.name
}
