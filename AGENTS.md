# ha-planetary-solar-system-card

TypeScript + Lit + Rollup → `dist/card.js`, Vitest, Biome + Prettier · Home Assistant Lovelace
custom card (HACS plugin) rendering a planetary solar system / sky view.

## Map

- `src/astronomy/` - ephemeris math (planet/moon/comet positions, orbital mechanics, solar position,
  parallax)
- `src/renderer/` - SVG rendering of bodies, orbits, labels, comets, seasons
- `src/card/` - the Lovelace card itself (config, template, styles, zoom, navigation, theming)
- `src/index.ts` - registers the custom element and `window.customCards` entry
- `scripts/demo/` - Playwright-based demo GIF recorder
- `docs/` - GitHub Pages demo (`docs/index.html`, `docs/card.js`)

## Conventions

Treat data from outside as untrusted: values from the card config and from Home Assistant
(`hass.states[...]`, entity attributes) are typed as possibly missing, and the config is validated
once, where it enters the card. Everything after that point trusts the validated result.

Cover every user-settable option with tests for its missing, wrong and empty value. Internal tables
and derived arrays need no such tests.

Keep index reads honest: `noUncheckedIndexedAccess` is on, so type fixed tables as tuples or iterate
instead of indexing.

## Tests

- `test/unit/` mirrors `src/` (same subfolders), one file per source file, run in-process, may reach
  into private fields. `card.*.test.ts` files split the card's tests by topic;
  `test/repo-rules.test.ts` lists the files that have no source file of their own.
- `test/integration/` drives the card only through the registered element
  (`ha-planetary-solar-system-card`): `createElement`, `setConfig`, attach/detach, `getCardSize`,
  `getStubConfig`, and assertions on `shadowRoot`. No private fields, no imports from `src/` other
  than `index`.
- `test/toolkit/` holds the shared helpers (`snap.ts`, `card.ts`, `sky.ts`) and the
  `observer-matrix.ts` fixture.
- Moving the private-field `card.*.test.ts` files through the DOM is still to do.
- `test/` is excluded from `tsc` (see `tsconfig.json`) until its tests are typed.

## Cautions

<important if="you are working on astronomy calculations (src/astronomy/) or renderer accuracy (src/renderer/), or a test in accuracy-*.test.ts is failing">

`accuracy-*.test.ts` files (e.g. `test/unit/astronomy/accuracy-ephemeris.test.ts`,
`test/unit/renderer/accuracy-horizon.test.ts`) check computed values against external reference
ephemeris data — they are ground truth, not adjustable expectations. If one fails, the bug is in the
source math; fix the implementation. Never loosen a tolerance, change an expected value, or edit
these tests to make them pass. </important>

<important if="you are changing the HACS manifest, release workflow, or how the card is distributed/versioned">

- `hacs.json` names the distributed file as `card.js`; HACS renders the repo's README at the release
  tag, not `main` — relative asset paths in README.md must resolve correctly from an old tag too.
- Releases are read from GitHub Releases (see README release badges); the publish workflow is
  `.github/workflows/card-publish-release.yml`. </important>

## Setup

Once per clone: `mise install`, then `mise run setup` (installs dependencies and enables the git
hooks).
