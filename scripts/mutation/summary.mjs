#!/usr/bin/env node
import { readFileSync } from "node:fs";

const reportPath = process.argv[2] ?? "reports/mutation/mutation.json";
const report = JSON.parse(readFileSync(reportPath, "utf8"));

const counts = (mutants) => {
  const by = (status) => mutants.filter((mutant) => mutant.status === status).length;
  const killed = by("Killed");
  const timeout = by("Timeout");
  const survived = by("Survived");
  const noCoverage = by("NoCoverage");
  const valid = killed + timeout + survived + noCoverage;
  const score = valid === 0 ? null : ((killed + timeout) / valid) * 100;
  return { score, killed, timeout, survived, noCoverage };
};

const row = (name, { score, killed, timeout, survived, noCoverage }) =>
  `| ${name} | ${score === null ? "n/a" : score.toFixed(2)} | ${killed} | ${timeout} | ${survived} | ${noCoverage} |`;

const files = Object.entries(report.files).sort(([a], [b]) => a.localeCompare(b));
const total = counts(files.flatMap(([, file]) => file.mutants));

console.log("## Mutation testing");
console.log();
console.log("| File | Score % | Killed | Timeout | Survived | No coverage |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
console.log(row("**All files**", total));
for (const [path, file] of files) console.log(row(path, counts(file.mutants)));
