#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const releaseTag = /^v(\d+)\.(\d+)\.(\d+)$/;
const preReleaseTag = /^v\d+\.\d+\.\d+-/;

const parts = (tag) => releaseTag.exec(tag).slice(1).map(Number);

const compare = (a, b) => {
  const [left, right] = [parts(a), parts(b)];
  const index = left.findIndex((value, i) => value !== right[i]);
  return index === -1 ? 0 : left[index] - right[index];
};

const current = process.argv[2];
if (preReleaseTag.test(current ?? "")) {
  console.log(`${current} is a pre-release, skipping the ordering check.`);
  process.exit(0);
}

if (!releaseTag.test(current ?? "")) {
  console.error(`Error: "${current}" is not a vX.Y.Z tag`);
  process.exit(1);
}

const previous = execFileSync("git", ["tag"], { encoding: "utf8" })
  .split("\n")
  .filter((tag) => releaseTag.test(tag) && tag !== current)
  .sort(compare)
  .at(-1);

if (!previous) {
  console.log("No previous release tag found — first release, proceeding.");
} else if (compare(current, previous) <= 0) {
  console.error(`Error: ${current} is not greater than previous release ${previous}`);
  process.exit(1);
} else {
  console.log(`Tag ${current} is valid (previous release: ${previous})`);
}
