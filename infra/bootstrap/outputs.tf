output "state_bucket" {
  description = "Set as the GitHub variable TOFU_STATE_BUCKET."
  value       = aws_s3_bucket.state.bucket
}

output "state_kms_key_id" {
  description = "Set as the GitHub variable TOFU_STATE_KMS_KEY."
  value       = aws_kms_key.state.arn
}

output "plan_role_arn" {
  description = "Set as the GitHub variable TOFU_PLAN_ROLE_ARN."
  value       = aws_iam_role.tofu["plan"].arn
}

output "apply_role_arn" {
  description = "Set as the GitHub variable TOFU_APPLY_ROLE_ARN (production-infra Environment)."
  value       = aws_iam_role.tofu["apply"].arn
}
