import { execFileSync } from "node:child_process";
import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import nodeResolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";

// The bundle is always dist/card.js: hacs.json "filename" points HACS at that exact file, and
// renaming it would break the resource URL of existing installs.
const version = process.env.VERSION ?? "0.0.0-dev";

const cssAsString = {
  name: "css-string",
  transform(code, id) {
    if (id.endsWith(".css")) {
      return { code: `export default ${JSON.stringify(code)};`, map: null };
    }
  },
};

// TypeScript 7 has no compiler API for a rollup plugin to call, so the tsc CLI compiles first.
const tscOutDir = "node_modules/.cache/tsc";
const tscBin = fileURLToPath(new URL("node_modules/typescript/bin/tsc", import.meta.url));
const tsc = {
  name: "tsc",
  buildStart() {
    for (const file of globSync("src/**/*.ts")) {
      this.addWatchFile(file);
    }
    execFileSync(
      process.execPath,
      [
        tscBin,
        "-p",
        "tsconfig.json",
        "--noEmit",
        "false",
        "--rootDir",
        "src",
        "--outDir",
        tscOutDir,
      ],
      { stdio: "inherit" }
    );
  },
};

export default {
  input: `${tscOutDir}/index.js`,
  watch: { exclude: "node_modules/**" },
  output: {
    file: "dist/card.js",
    format: "es",
    banner: `/* ${process.env.npm_package_name} v${version} */`,
    intro: `const __CARD_VERSION__ = '${version}';`,
  },
  plugins: [
    tsc,
    nodeResolve(),
    cssAsString,
    ...(process.env.NODE_ENV === "production" ? [terser()] : []),
  ],
};
