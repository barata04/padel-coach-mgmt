import type { UserConfig } from "@commitlint/types";

const config: UserConfig = {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "scope-enum": [
      2,
      "always",
      ["web", "api", "scoring", "contracts", "db", "sync", "infra", "ci", "docs"],
    ],
  },
};

export default config;
