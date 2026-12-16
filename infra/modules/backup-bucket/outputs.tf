output "bucket" {
  description = "The bucket name, for WALG_S3_PREFIX."
  value       = aws_s3_bucket.this.bucket
}
