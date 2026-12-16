// The workflow's entry point (node packages/ops/src/cli.ts <command> ...): reads AWS CLI JSON
// output from files and exits non-zero when a guardrail fails (S7 D7, D9).
import { readFileSync } from "node:fs";
import { sessionCookie } from "./session.ts";
import { expiresAt, leftovers, shouldTearDown, untaggedLeftovers } from "./stack.ts";

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const [command, ...args] = process.argv.slice(2);

switch (command) {
  case "expires-at": {
    console.log(expiresAt(new Date(), Number(args[0])));
    break;
  }
  case "session-cookie": {
    // The secret comes from the environment, never an argument (it would show in the process list).
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret || !args[0])
      throw new Error("usage: BETTER_AUTH_SECRET=... cli.ts session-cookie <token>");
    console.log(sessionCookie(args[0], secret, true));
    break;
  }
  case "should-tear-down": {
    const [tagged, mode] = args;
    const r = shouldTearDown(
      json(tagged ?? "").ResourceTagMappingList ?? [],
      new Date(),
      mode === "nightly",
    );
    console.error(r.reason);
    console.log(r.destroy ? "true" : "false");
    break;
  }
  case "leftovers": {
    const [tagged, enis, logs, params] = args;
    const found = [
      ...leftovers(json(tagged ?? "").ResourceTagMappingList ?? []),
      ...untaggedLeftovers({
        networkInterfaces: json(enis ?? "").NetworkInterfaces ?? [],
        logGroups: json(logs ?? "").logGroups ?? [],
        parameters: json(params ?? "").Parameters ?? [],
      }),
    ];
    if (found.length > 0) {
      console.error(`Left behind after destroy:\n${found.join("\n")}`);
      process.exit(1);
    }
    console.log("Nothing left behind.");
    break;
  }
  default:
    console.error(
      "usage: cli.ts expires-at <hours> | should-tear-down <tagged.json> [nightly] | leftovers <tagged.json> <enis.json> <logs.json> <params.json>",
    );
    process.exit(2);
}
