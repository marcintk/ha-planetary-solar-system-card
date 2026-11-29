#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const label = "mutation-testing";
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REPOSITORY_OWNER } =
  process.env;

if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_RUN_ID || !GITHUB_REPOSITORY_OWNER) {
  console.error(
    "Needs the GitHub Actions environment (GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REPOSITORY_OWNER) and GH_TOKEN."
  );
  process.exit(1);
}

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
const runUrl = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;

try {
  gh(
    "label",
    "create",
    label,
    "--color",
    "BFD4F2",
    "--description",
    "Weekly Stryker run failed or fell below its score gate"
  );
} catch {
  // the label already exists
}

const open = JSON.parse(
  gh("issue", "list", "--label", label, "--state", "open", "--json", "number")
);

if (open.length > 0) {
  gh("issue", "comment", String(open[0].number), "--body", `Failed again: ${runUrl}`);
  console.log(`Commented on issue #${open[0].number}`);
} else {
  const url = gh(
    "issue",
    "create",
    "--title",
    "Weekly mutation run failed",
    "--label",
    label,
    "--assignee",
    GITHUB_REPOSITORY_OWNER,
    "--body",
    `The weekly Stryker run failed, either below its score gate or because the run itself broke: ${runUrl}. The HTML report is attached to that run for 14 days.`
  );
  console.log(`Opened ${url}`);
}
