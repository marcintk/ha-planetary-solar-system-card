import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const testRoot = import.meta.dirname;
const root = path.resolve(testRoot, "..");
const integrationFiles = readdirSync(path.join(testRoot, "integration")).filter((name) =>
  name.endsWith(".test.ts")
);

function testFilesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return testFilesUnder(entryPath);
    return entry.name.endsWith(".test.ts") ? [entryPath] : [];
  });
}

const unitTestsWithoutOwnSourceFile = [
  "astronomy/accuracy-altitude",
  "astronomy/accuracy-ephemeris",
  "card/gallery/backoff-integration",
  "card/gallery/source-resolver-dscovr-earth-identifier",
  "renderer/accuracy-horizon",
  "renderer/accuracy-orbit-distance",
  "renderer/accuracy-twilight",
  "renderer/collision",
  "snapshot",
];

describe("test layout", () => {
  it.each(integrationFiles)("%s uses only the card's public interface", (name) => {
    const source = readFileSync(path.join(testRoot, "integration", name), "utf8");
    expect(source).not.toMatch(/(?:card|el)\._[a-z]/i);
    expect(source).not.toMatch(/from "\.\.\/\.\.\/src\/(?!index)/);
  });

  it("keeps every unit test file next to a source file", () => {
    const unitRoot = path.join(testRoot, "unit");
    const orphans = testFilesUnder(unitRoot)
      .map((file) => path.relative(unitRoot, file).replace(/\.test\.ts$/, ""))
      .filter((name) => {
        const directory = path.dirname(name);
        const stem = path.basename(name).split(".")[0] ?? "";
        const sourceFile = path.join(root, "src", directory, `${stem}.ts`);
        return !readdirSync(path.dirname(sourceFile)).includes(`${stem}.ts`);
      });
    expect(orphans).toEqual(unitTestsWithoutOwnSourceFile);
  });
});

describe("git hooks wiring", () => {
  it("has an executable .githooks/pre-push that runs the check gate", () => {
    const hookPath = path.join(root, ".githooks", "pre-push");
    const stat = statSync(hookPath);
    expect(stat.mode & 0o111).toBeTruthy();
    const content = readFileSync(hookPath, "utf8");
    expect(content).toContain("mise run pre-push");
    const tasks = readFileSync(path.join(root, "mise.toml"), "utf8");
    const prePush = tasks.split("[tasks.pre-push]")[1]?.split("\n[")[0];
    expect(prePush).toContain('{ task = "check" }');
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
