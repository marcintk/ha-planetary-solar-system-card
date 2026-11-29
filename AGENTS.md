# CLAUDE.md

Home Assistant Lovelace custom card rendering a planetary solar system / sky view. TypeScript + Lit,
bundled with Rollup to `dist/card.js`, distributed via HACS.

## Project map

- `src/astronomy/` - ephemeris math (planet/moon/comet positions, orbital mechanics, solar position,
  parallax)
- `src/renderer/` - SVG rendering of bodies, orbits, labels, comets, seasons
- `src/card/` - the Lovelace card itself (config, template, styles, zoom, navigation, theming)
- `src/index.ts` - registers the custom element and `window.customCards` entry
- `test/` - Vitest specs mirroring `src/`, plus `test/fixtures` and `test/helpers`
- `scripts/demo/` - Playwright-based demo GIF recorder
- `docs/` - GitHub Pages demo (`docs/index.html`, `docs/card.js`)

<important if="you need to run commands to build, test, lint, or generate code">

```bash
mise install           # provision the toolchain (mise.toml)
mise run setup         # npm ci + enable git hooks, once per clone

mise run build         # bundle src/ → dist/card.js
mise run build-prod    # minified build (VERSION env var stamps the bundle)
mise run dev           # rollup watch mode
mise run pages         # stage the GitHub Pages site in _site/ (docs/ plus the production bundle)
mise run demo          # record docs/demo.gif (needs ffmpeg and playwright chromium)

# read-only checks
mise run test          # run tests
mise run coverage      # run tests with the 100% coverage gate
mise run typecheck     # tsc --noEmit
mise run lint          # typecheck + biome check + prettier check
mise run check         # everything CI runs: lint + coverage
mise run ci            # what the build workflow runs: build + check

# these rewrite files
mise run fix           # biome lint + format of the whole repo
mise run format-md     # prettier for markdown files
```

Each mise task wraps the matching `npm run` script; `mise tasks ls` lists them.

Git hooks (`.githooks/`, enabled by `mise run setup`): `pre-commit` refuses commits on `main` and
runs `lint` when a `.ts`, `.mjs`, `.js`, `.cjs`, `.json`, `.jsonc` or `.md` file is staged;
`pre-push` runs `check`. Neither fixes anything, so after a failed commit run `mise run fix` and
`mise run format-md`, then re-stage.

`mise run ci` is what CI (`.github/workflows/card-build-and-test.yml`) runs verbatim — run it
locally before considering work done. </important>

<important if="you are writing or modifying tests, or about to report a task complete">

Coverage thresholds in `vitest.config.mjs` are set to 100% (statements, branches, functions, lines)
for `src/**/*.ts`. Any new or changed source code needs matching test coverage — run
`mise run coverage` before considering work done. </important>

<important if="you are working on astronomy calculations (src/astronomy/) or renderer accuracy (src/renderer/), or a test in accuracy-*.test.ts is failing">

`accuracy-*.test.ts` files (e.g. `test/astronomy/accuracy-ephemeris.test.ts`,
`test/renderer/accuracy-horizon.test.ts`) check computed values against external reference ephemeris
data — they are ground truth, not adjustable expectations. If one fails, the bug is in the source
math; fix the implementation. Never loosen a tolerance, change an expected value, or edit these
tests to make them pass. </important>

<important if="you are changing the HACS manifest, release workflow, or how the card is distributed/versioned">

- `hacs.json` names the distributed file as `card.js`; HACS renders the repo's README at the release
  tag, not `main` — relative asset paths in README.md must resolve correctly from an old tag too.
- Releases are read from GitHub Releases (see README release badges); the publish workflow is
`.github/workflows/card-publish-release.yml`.
</important>
