# One-time AWS setup for OpenTofu state and CI access (S4 D4). Applied once from the owner's
# machine with their own AWS credentials; everything else runs in CI through GitHub OIDC.
# Its own state is local and encrypted with a passphrase (TF_VAR_state_passphrase), so the
# encrypted file can be committed: infra/bootstrap/terraform.tfstate.

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  encryption {
    key_provider "pbkdf2" "passphrase" {
      passphrase = var.state_passphrase
    }
    method "aes_gcm" "local" {
      keys = key_provider.pbkdf2.passphrase
    }
    state {
      method   = method.aes_gcm.local
      enforced = true
    }
    plan {
      method   = method.aes_gcm.local
      enforced = true
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      project    = "padel-coach-mgmt"
      env        = "bootstrap"
      managed_by = "opentofu"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  account_id   = data.aws_caller_identity.current.account_id
  state_bucket = "padel-coach-mgmt-tofu-state-${local.account_id}"
  repo         = "${var.github_owner}/${var.github_repo}"
}

# --- State bucket and the key that encrypts state files (OpenTofu state encryption) ---

resource "aws_kms_key" "state" {
  description             = "OpenTofu state encryption for padel-coach-mgmt"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}

resource "aws_kms_alias" "state" {
  name          = "alias/padel-coach-mgmt-tofu-state"
  target_key_id = aws_kms_key.state.key_id
}

resource "aws_s3_bucket" "state" {
  bucket = local.state_bucket
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.state.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    id     = "old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }
}

data "aws_iam_policy_document" "state_bucket" {
  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]
    resources = [
      aws_s3_bucket.state.arn,
      "${aws_s3_bucket.state.arn}/*",
    ]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "state" {
  bucket = aws_s3_bucket.state.id
  policy = data.aws_iam_policy_document.state_bucket.json
}

# --- GitHub OIDC: no long-lived AWS keys in CI (ADR-010 §5) ---

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "trust" {
  for_each = {
    # Plans run on pull requests; applies only in the protected production-infra Environment.
    plan  = "repo:${local.repo}:pull_request"
    apply = "repo:${local.repo}:environment:production-infra"
  }
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = [each.value]
    }
  }
}

resource "aws_iam_role" "tofu" {
  for_each             = data.aws_iam_policy_document.trust
  name                 = "padel-coach-mgmt-tofu-${each.key}"
  assume_role_policy   = each.value.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "state_access" {
  for_each = toset(["plan", "apply"])
  statement {
    sid       = "ListState"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.state.arn]
  }
  statement {
    sid       = "ReadState"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.state.arn}/*"]
  }
  # Plans only take and release the lock file; applies also write the state.
  statement {
    sid       = "WriteState"
    actions   = ["s3:PutObject", "s3:DeleteObject"]
    resources = each.key == "apply" ? ["${aws_s3_bucket.state.arn}/*"] : ["${aws_s3_bucket.state.arn}/*.tflock"]
  }
  statement {
    sid       = "StateKey"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey", "kms:DescribeKey"]
    resources = [aws_kms_key.state.arn]
  }
}

resource "aws_iam_role_policy" "state_access" {
  for_each = aws_iam_role.tofu
  name     = "tofu-state"
  role     = each.value.id
  policy   = data.aws_iam_policy_document.state_access[each.key].json
}

# S4b: what envs/prod-hetzner manages in AWS itself, the SES domain and its SMTP user (S4 D16).
# Plans read; applies also write, and IAM writes are limited to the app's own users.
data "aws_iam_policy_document" "email" {
  for_each = toset(["plan", "apply"])
  statement {
    sid = "ReadEmail"
    actions = [
      "ses:GetAccount", "ses:GetEmailIdentity", "ses:ListEmailIdentities", "ses:ListTagsForResource",
      "iam:GetUser", "iam:GetUserPolicy", "iam:ListUserPolicies", "iam:ListAttachedUserPolicies",
      "iam:ListAccessKeys", "iam:ListGroupsForUser",
    ]
    resources = ["*"]
  }
  dynamic "statement" {
    for_each = each.key == "apply" ? [1] : []
    content {
      sid = "WriteSes"
      actions = [
        "ses:CreateEmailIdentity", "ses:DeleteEmailIdentity", "ses:PutEmailIdentityDkimAttributes",
        "ses:PutEmailIdentityMailFromAttributes", "ses:TagResource", "ses:UntagResource",
      ]
      resources = ["*"]
    }
  }
  dynamic "statement" {
    for_each = each.key == "apply" ? [1] : []
    content {
      sid = "WriteSmtpUser"
      actions = [
        "iam:CreateUser", "iam:DeleteUser", "iam:TagUser", "iam:UntagUser", "iam:PutUserPolicy",
        "iam:DeleteUserPolicy", "iam:CreateAccessKey", "iam:DeleteAccessKey",
      ]
      resources = ["arn:aws:iam::${data.aws_caller_identity.current.account_id}:user/padel-*"]
    }
  }
}

resource "aws_iam_role_policy" "email" {
  for_each = aws_iam_role.tofu
  name     = "tofu-email"
  role     = each.value.id
  policy   = data.aws_iam_policy_document.email[each.key].json
}
