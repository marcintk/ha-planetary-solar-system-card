- Load both Moon tiles and the full-screen panel from the one `730x730` frame on
  `assets.science.nasa.gov`, not from `svs.gsfc.nasa.gov/vis` or a `216x216` thumbnail. The tiles
  had stopped showing the Moon from the old paths, and the new URL builder publishes that single
  size (#338).
- Colour the Moon photo only by the Moon's own altitude (extinction, behind `gallery.mymoon_tint`,
  off by default) through a `multiply` layer, and let Sun elevation change only that layer's alpha,
  never its colour. `mix-blend-mode: color` replaces hue and saturation, so it cannot imitate added
  sky light and turned a high Moon reddish after sunset, while `multiply` filters the photo and
  leaves its black surround black (#339, #340).
- To mutation-test a module-level value, call `vi.resetModules()` and re-import the module inside
  the test. `stryker.config.json` sets `ignoreStatic`, so a value built only by a top-level import
  is never counted (#339).
- Do not run mutation tasks in parallel while `.human-factor` is missing from `stryker_ignore` in
  `mise.toml`. Stryker copies `.human-factor/scratch` and can crash with ENOENT when parallel
  sealers change it mid-copy (#339).
- Do not add a tool or plugin that calls the `typescript` package's JS API (such as
  `@rollup/plugin-typescript`); run the `tsc` CLI as a subprocess instead. TypeScript 7 has no
  classic JS API, so such tools crash (rollup/plugins#2016, #347).
- Add, remove and inspect npm packages with the `mise run deps-*` tasks, not bare `npm`. The tasks
  run with the repo-local npm cache from `mise.toml`, while an `npm ci` using `~/.npm` failed in the
  sandbox and left `node_modules` empty (#347).
