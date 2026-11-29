import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

describe("git hooks wiring", () => {
  it("has an executable .githooks/pre-push that runs the check gate", () => {
    const hookPath = path.join(root, ".githooks", "pre-push");
    const stat = statSync(hookPath);
    expect(stat.mode & 0o111).toBeTruthy();
    const content = readFileSync(hookPath, "utf8");
    expect(content).toContain("mise run check");
  });

  it("has an executable .githooks/pre-commit that runs lint and blocks main", () => {
    const hookPath = path.join(root, ".githooks", "pre-commit");
    const stat = statSync(hookPath);
    expect(stat.mode & 0o111).toBeTruthy();
    const content = readFileSync(hookPath, "utf8");
    expect(content).toContain("mise run pre-commit");
    const tasks = readFileSync(path.join(root, "mise.toml"), "utf8");
    expect(tasks).toContain("git branch --show-current");
    expect(tasks).toContain("lint-staged");
  });

  it("wires package.json prepare script to point git at .githooks", () => {
    const pkgPath = path.join(root, "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    expect(pkg.scripts.prepare).toContain("git config core.hooksPath .githooks");
  });
});
