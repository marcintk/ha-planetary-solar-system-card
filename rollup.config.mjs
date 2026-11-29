import nodeResolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";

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

export default {
  input: "src/index.ts",
  output: {
    file: "dist/card.js",
    format: "es",
    banner: `/* ${process.env.npm_package_name} v${version} */`,
    intro: `const __CARD_VERSION__ = '${version}';`,
  },
  plugins: [
    nodeResolve(),
    typescript(),
    cssAsString,
    ...(process.env.NODE_ENV === "production" ? [terser()] : []),
  ],
};
