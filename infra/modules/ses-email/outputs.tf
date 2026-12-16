output "from_address" {
  description = "MAIL_FROM for the API."
  value       = local.from_address
}

output "smtp_host" {
  description = "SMTP_HOST for the API."
  value       = "email-smtp.${data.aws_region.current.region}.amazonaws.com"
}

output "smtp_user" {
  description = "SMTP_USER for the API."
  value       = aws_iam_access_key.smtp.id
}

output "smtp_password" {
  description = "SMTP_PASSWORD for the API (SES SMTP password derived from the access key)."
  value       = aws_iam_access_key.smtp.ses_smtp_password_v4
  sensitive   = true
}
