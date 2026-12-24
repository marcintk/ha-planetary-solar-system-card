Fix MOON and MY MOON not rendering after a NASA SVS change Reported by the human on 2026-12-23: both
moon tiles stopped showing the Moon; they suspect a change on NASA's side. Not yet verified. Both
tiles load the same frame from svs.gsfc.nasa.gov, built in
src/card/gallery/source-resolver-svs-moon.ts (product id per year, 216x216 thumb, 730x730 full
size). Planner to find out by web research what changed (path, sizes, product id, hotlink or
cross-origin headers) before choosing a fix.
