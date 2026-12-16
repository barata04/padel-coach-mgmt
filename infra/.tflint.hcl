# tflint for every module and environment (ADR-010 §1). Run from each directory with
# `tflint --config "$(git rev-parse --show-toplevel)/infra/.tflint.hcl"`.
config {
  call_module_type = "local"
}

plugin "terraform" {
  enabled = true
  preset  = "recommended"
}

rule "terraform_documented_variables" {
  enabled = true
}

rule "terraform_documented_outputs" {
  enabled = true
}
