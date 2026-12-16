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
