# S7: what the on-demand AWS stack needs from the account, made once with the rest of bootstrap.
# - The aws-ondemand role, assumable only from this repository's aws-ondemand Environment.
# - A permissions boundary: that role, and every role it creates, stays within the stack's
#   services in eu-central-1, its own state key and roles named padel-ondemand-*.
# - Read access for pull request plans (the plan role).
# - The $20/month budget with email alerts (S7 D7). It lives here, not in the stack, so it also
#   watches the account while no stack is up, e.g. after a teardown that left something behind.

locals {
  ondemand_prefix = "padel-ondemand"
  ondemand_region = "eu-central-1"
  ondemand_state  = "${aws_s3_bucket.state.arn}/aws-ondemand/*"
  ondemand_roles  = "arn:aws:iam::${local.account_id}:role/${local.ondemand_prefix}-*"
  # Global services, exempt from the region rule.
  ondemand_global  = ["iam:*", "route53:*", "sts:*"]
  ondemand_service = ["ec2:*", "ecs:*", "elasticloadbalancing:*", "rds:*", "ssm:*", "logs:*", "acm:*", "route53:*", "tag:GetResources", "s3:*", "kms:*", "iam:*", "sts:*"]
}

data "aws_iam_policy_document" "ondemand_boundary" {
  statement {
    sid       = "StackServices"
    actions   = local.ondemand_service
    resources = ["*"]
  }
  statement {
    sid         = "OnlyEuCentral1"
    effect      = "Deny"
    not_actions = local.ondemand_global
    resources   = ["*"]
    condition {
      test     = "StringNotEquals"
      variable = "aws:RequestedRegion"
      values   = [local.ondemand_region]
    }
  }
  statement {
    sid           = "NoOtherStateKeys"
    effect        = "Deny"
    actions       = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    not_resources = [local.ondemand_state]
  }
  statement {
    sid     = "NoOtherRoles"
    effect  = "Deny"
    actions = ["iam:*"]
    not_resources = [
      local.ondemand_roles,
      "arn:aws:iam::${local.account_id}:role/aws-service-role/*",
    ]
  }
}

resource "aws_iam_policy" "ondemand_boundary" {
  name        = "${local.ondemand_prefix}-boundary"
  description = "Upper limit for the on-demand stack's CI role and the roles it creates (S7)."
  policy      = data.aws_iam_policy_document.ondemand_boundary.json
}

data "aws_iam_policy_document" "ondemand_trust" {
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
      values   = ["repo:${local.repo}:environment:aws-ondemand"]
    }
  }
}

resource "aws_iam_role" "ondemand" {
  name                 = "${local.ondemand_prefix}-ci"
  assume_role_policy   = data.aws_iam_policy_document.ondemand_trust.json
  permissions_boundary = aws_iam_policy.ondemand_boundary.arn
  max_session_duration = 3600
}

data "aws_iam_policy_document" "ondemand" {
  statement {
    sid       = "StackServices"
    actions   = ["ec2:*", "ecs:*", "elasticloadbalancing:*", "rds:*", "logs:*", "acm:*", "route53:*", "tag:GetResources"]
    resources = ["*"]
  }
  statement {
    sid       = "StackParameters"
    actions   = ["ssm:*"]
    resources = ["arn:aws:ssm:${local.ondemand_region}:${local.account_id}:parameter/${local.ondemand_prefix}/*"]
  }
  statement {
    sid       = "DescribeParameters"
    actions   = ["ssm:DescribeParameters"]
    resources = ["*"]
  }
  statement {
    sid       = "ListState"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.state.arn]
  }
  statement {
    sid       = "OwnStateKey"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = [local.ondemand_state]
  }
  statement {
    sid       = "StateEncryption"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey", "kms:DescribeKey"]
    resources = [aws_kms_key.state.arn]
  }
  # Task roles: only padel-ondemand-*, and only with the same boundary.
  statement {
    sid       = "CreateBoundedRoles"
    actions   = ["iam:CreateRole", "iam:PutRolePermissionsBoundary"]
    resources = [local.ondemand_roles]
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.ondemand_boundary.arn]
    }
  }
  statement {
    sid = "ManageOwnRoles"
    actions = [
      "iam:GetRole", "iam:DeleteRole", "iam:TagRole", "iam:UntagRole", "iam:UpdateAssumeRolePolicy",
      "iam:PutRolePolicy", "iam:GetRolePolicy", "iam:DeleteRolePolicy", "iam:ListRolePolicies",
      "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole", "iam:PassRole",
    ]
    resources = [local.ondemand_roles]
  }
  statement {
    sid       = "ServiceLinkedRoles"
    actions   = ["iam:CreateServiceLinkedRole"]
    resources = ["arn:aws:iam::${local.account_id}:role/aws-service-role/*"]
    condition {
      test     = "StringLike"
      variable = "iam:AWSServiceName"
      values   = ["ecs.amazonaws.com", "elasticloadbalancing.amazonaws.com", "rds.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "ondemand" {
  name   = "aws-ondemand"
  role   = aws_iam_role.ondemand.id
  policy = data.aws_iam_policy_document.ondemand.json
}

# Pull request plans of envs/aws-ondemand: describe and read, never write (S7 §4).
data "aws_iam_policy_document" "ondemand_read" {
  statement {
    sid = "DescribeStack"
    actions = [
      "ec2:Describe*", "ecs:Describe*", "ecs:List*", "elasticloadbalancing:Describe*",
      "rds:Describe*", "rds:ListTagsForResource", "logs:Describe*", "logs:ListTagsForResource",
      "acm:DescribeCertificate", "acm:ListTagsForCertificate", "route53:Get*", "route53:List*",
      "ssm:DescribeParameters", "ssm:ListTagsForResource",
    ]
    resources = ["*"]
  }
  statement {
    sid       = "ReadStackParameters"
    actions   = ["ssm:GetParameter", "ssm:GetParameters"]
    resources = ["arn:aws:ssm:${local.ondemand_region}:${local.account_id}:parameter/${local.ondemand_prefix}/*"]
  }
  statement {
    sid       = "ReadStackRoles"
    actions   = ["iam:GetRole", "iam:GetRolePolicy", "iam:ListRolePolicies", "iam:ListAttachedRolePolicies"]
    resources = [local.ondemand_roles]
  }
}

resource "aws_iam_role_policy" "ondemand_read" {
  name   = "aws-ondemand-read"
  role   = aws_iam_role.tofu["plan"].id
  policy = data.aws_iam_policy_document.ondemand_read.json
}

resource "aws_budgets_budget" "ondemand" {
  name         = "padel-coach-mgmt-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = [50, 80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.budget_email]
    }
  }
}
