// The on-demand stack's guardrails (S7 D7, D9), as pure functions over AWS CLI output, so they
// are unit-tested; src/cli.ts feeds them from the workflow.

/** One entry of `aws resourcegroupstaggingapi get-resources` (ResourceTagMappingList). */
export interface TaggedResource {
  readonly ResourceARN: string;
  readonly Tags?: readonly { readonly Key: string; readonly Value: string }[];
}

const tag = (r: TaggedResource, key: string) => r.Tags?.find((t) => t.Key === key)?.Value;

/**
 * ARNs still tagged env=aws-ondemand after a destroy (S7 D9). The Tagging API keeps returning
 * some deleted resources for a while, and inactive ECS task definitions stay listed by design
 * (accepted by D9), so those are left out.
 */
export function leftovers(resources: readonly TaggedResource[]): string[] {
  return resources
    .filter((r) => tag(r, "env") === "aws-ondemand")
    .map((r) => r.ResourceARN)
    .filter((arn) => !/^arn:aws:ecs:[^:]+:\d+:task-definition\//.test(arn))
    .sort();
}

/** Untagged leftovers the Tagging API can't see, from their own APIs' output (S7 D9). */
export interface UntaggedScan {
  /** `aws ec2 describe-network-interfaces` NetworkInterfaces, filtered to the stack's VPC name. */
  readonly networkInterfaces: readonly { readonly NetworkInterfaceId: string }[];
  /** `aws logs describe-log-groups --log-group-name-prefix /padel-ondemand/` logGroups. */
  readonly logGroups: readonly { readonly logGroupName: string }[];
  /** `aws ssm describe-parameters` for the /padel-ondemand/ path. */
  readonly parameters: readonly { readonly Name: string }[];
}

export function untaggedLeftovers(scan: UntaggedScan): string[] {
  return [
    ...scan.networkInterfaces.map((n) => `eni:${n.NetworkInterfaceId}`),
    ...scan.logGroups.map((g) => `log-group:${g.logGroupName}`),
    ...scan.parameters.map((p) => `ssm:${p.Name}`),
  ].sort();
}

/**
 * Whether the stack should be torn down now (S7 D7): `nightly` destroys any stack; otherwise
 * only one whose earliest `expires_at` has passed. A stack with no readable expiry is expired.
 */
export function shouldTearDown(
  resources: readonly TaggedResource[],
  now: Date,
  nightly: boolean,
): { readonly destroy: boolean; readonly reason: string } {
  const stack = resources.filter((r) => tag(r, "env") === "aws-ondemand");
  if (stack.length === 0) return { destroy: false, reason: "no stack" };
  if (nightly) return { destroy: true, reason: "nightly teardown" };
  const times = stack.map((r) => Date.parse(tag(r, "expires_at") ?? ""));
  if (times.some((t) => Number.isNaN(t))) return { destroy: true, reason: "no expiry tag" };
  const earliest = Math.min(...times);
  return earliest <= now.getTime()
    ? { destroy: true, reason: `expired at ${new Date(earliest).toISOString()}` }
    : { destroy: false, reason: `expires at ${new Date(earliest).toISOString()}` };
}

/** `expires_at` for an `up` run: now plus `hours`, which must be 1 to 24 (S7 D7). */
export function expiresAt(now: Date, hours: number): string {
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
    throw new Error("hours must be a whole number from 1 to 24");
  }
  return new Date(now.getTime() + hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
}
