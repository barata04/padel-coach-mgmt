# The WAL-G bucket on Hetzner Object Storage, in another location than the server (S4 D11).
# Hetzner Object Storage speaks S3, so the AWS provider manages the bucket through its endpoint.
# The access keys are created in the Hetzner console (S4 §5) and passed in as variables.

terraform {
  required_version = ">= 1.13.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

resource "aws_s3_bucket" "this" {
  bucket = var.bucket_name
  lifecycle {
    prevent_destroy = true
  }
}
