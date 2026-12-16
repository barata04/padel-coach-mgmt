variable "region" {
  description = "AWS region for the state bucket, KMS key and (S4b) SES."
  type        = string
  default     = "eu-central-1"
}

variable "github_owner" {
  description = "GitHub owner of the repository allowed to assume the CI roles."
  type        = string
  default     = "barata04"
}

variable "github_repo" {
  description = "GitHub repository allowed to assume the CI roles."
  type        = string
  default     = "padel-coach-mgmt"
}

variable "state_passphrase" {
  description = "Encrypts this stack's own local state (at least 16 characters). Keep it in a password manager."
  type        = string
  sensitive   = true
  validation {
    condition     = length(var.state_passphrase) >= 16
    error_message = "Use a passphrase of at least 16 characters."
  }
}

variable "budget_email" {
  description = "Where AWS Budgets alerts go (S7 D7). Kept out of the repository: pass it as TF_VAR_budget_email."
  type        = string
  sensitive   = true
}

variable "monthly_budget_usd" {
  description = "The account's monthly budget in USD (S7 D7)."
  type        = number
  default     = 20
}
