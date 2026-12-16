import { describe, expect, it } from "vitest";
import { expiresAt, leftovers, shouldTearDown, untaggedLeftovers } from "./stack.ts";

const res = (arn: string, tags: Record<string, string>) => ({
  ResourceARN: arn,
  Tags: Object.entries(tags).map(([Key, Value]) => ({ Key, Value })),
});
const NOW = new Date("2026-12-16T12:00:00Z");

describe("leftover check (S7 D9)", () => {
  it("passes on an empty account", () => {
    expect(leftovers([])).toEqual([]);
    expect(untaggedLeftovers({ networkInterfaces: [], logGroups: [], parameters: [] })).toEqual([]);
  });

  it("lists the stack's resources, but not other envs or inactive task definitions", () => {
    const found = leftovers([
      res("arn:aws:rds:eu-central-1:1:db:padel-ondemand", { env: "aws-ondemand" }),
      res("arn:aws:ecs:eu-central-1:1:task-definition/padel-ondemand-api:3", {
        env: "aws-ondemand",
      }),
      res("arn:aws:ses:eu-central-1:1:identity/example.com", { env: "prod-hetzner" }),
      res("arn:aws:ec2:eu-central-1:1:vpc/vpc-1", { env: "aws-ondemand" }),
      { ResourceARN: "arn:aws:s3:::untagged" },
    ]);
    expect(found).toEqual([
      "arn:aws:ec2:eu-central-1:1:vpc/vpc-1",
      "arn:aws:rds:eu-central-1:1:db:padel-ondemand",
    ]);
  });

  it("lists untagged leftovers from their own APIs", () => {
    expect(
      untaggedLeftovers({
        networkInterfaces: [{ NetworkInterfaceId: "eni-1" }],
        logGroups: [{ logGroupName: "/padel-ondemand/api" }],
        parameters: [{ Name: "/padel-ondemand/DATABASE_URL" }],
      }),
    ).toEqual(["eni:eni-1", "log-group:/padel-ondemand/api", "ssm:/padel-ondemand/DATABASE_URL"]);
  });
});

describe("teardown schedule (S7 D7)", () => {
  const stack = (expires: string) => [
    res("arn:aws:ec2:eu-central-1:1:vpc/vpc-1", { env: "aws-ondemand", expires_at: expires }),
  ];

  it("destroys an expired stack, keeps a live one, and ignores an empty account", () => {
    expect(shouldTearDown(stack("2026-12-16T11:59:00Z"), NOW, false).destroy).toBe(true);
    expect(shouldTearDown(stack("2026-12-16T13:00:00Z"), NOW, false).destroy).toBe(false);
    expect(shouldTearDown([], NOW, true).destroy).toBe(false);
  });

  it("destroys any stack at night, and one without a readable expiry", () => {
    expect(shouldTearDown(stack("2026-12-17T00:00:00Z"), NOW, true).destroy).toBe(true);
    expect(shouldTearDown(stack("soon"), NOW, false)).toEqual({
      destroy: true,
      reason: "no expiry tag",
    });
  });

  it("caps the lifetime at 24 hours", () => {
    expect(expiresAt(NOW, 4)).toBe("2026-12-16T16:00:00Z");
    expect(() => expiresAt(NOW, 25)).toThrow();
    expect(() => expiresAt(NOW, 0)).toThrow();
  });
});
