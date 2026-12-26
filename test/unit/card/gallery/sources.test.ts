import { beforeEach, describe, expect, it, vi } from "vitest";

let DEBUG_ROW_SPECS: typeof import("../../../../src/card/gallery/sources.js").DEBUG_ROW_SPECS;
let DEBUG_ROWS: typeof import("../../../../src/card/gallery/sources.js").DEBUG_ROWS;
let IMAGE_SOURCES: typeof import("../../../../src/card/gallery/sources.js").IMAGE_SOURCES;
let SOURCES: typeof import("../../../../src/card/gallery/sources.js").SOURCES;

describe("SOURCES catalog", () => {
  // A fresh copy of the module for each test, so its top-level tables are built while the test
  // runs — otherwise mutation testing can't tell which tests depend on them.
  beforeEach(async () => {
    vi.resetModules();
    ({ DEBUG_ROW_SPECS, DEBUG_ROWS, IMAGE_SOURCES, SOURCES } = await import(
      "../../../../src/card/gallery/sources.js"
    ));
  });

  it("lists the debug rows in the overlay's display order", () => {
    expect(DEBUG_ROWS).toEqual(["mymoon", "moon", "sun", "earth-url", "earth-img"]);
  });

  it("says which overlay columns each debug row can fill", () => {
    expect(DEBUG_ROW_SPECS).toEqual({
      mymoon: { hasCacheStep: true, canRetry: false },
      moon: { hasCacheStep: true, canRetry: false },
      sun: { hasCacheStep: true, canRetry: true },
      "earth-url": { hasCacheStep: true, canRetry: false },
      "earth-img": { hasCacheStep: false, canRetry: false },
    });
  });

  it("lists the sources in the fixed render order", () => {
    expect(IMAGE_SOURCES).toEqual(["mymoon", "moon", "earth", "sun"]);
  });

  it("names each source for the error banner, the tile, and the panel status bar", () => {
    expect(SOURCES.mymoon.label).toBe("NASA SVS Moon");
    expect(SOURCES.moon.label).toBe("NASA SVS Moon");
    expect(SOURCES.earth.label).toBe("DSCOVR Earth");
    expect(SOURCES.sun.label).toBe("SDO HMI Continuum");

    expect(IMAGE_SOURCES.map((s) => SOURCES[s].tile)).toEqual(["MY MOON", "MOON", "EARTH", "SUN"]);
    expect(IMAGE_SOURCES.map((s) => SOURCES[s].body)).toEqual(["MOON", "MOON", "EARTH", "SUN"]);
  });

  it("tells each tile apart by where it is looking from", () => {
    // Four tiles, two of which show the same body, so the vantage is the only thing that
    // distinguishes them — it has to be the part that varies, in the same slot every time.
    expect(IMAGE_SOURCES.map((s) => SOURCES[s].tooltip)).toEqual([
      "Moon from your sky · NASA SVS render",
      "Moon from Earth's centre · NASA SVS render",
      "Earth from Sun–Earth L1 · DSCOVR spacecraft",
      "Sun from Earth geosync orbit · SDO spacecraft",
    ]);
  });

  it("calls the moon frames renders and the photographs captures", () => {
    expect(SOURCES.mymoon.verb).toBe("rendered");
    expect(SOURCES.moon.verb).toBe("rendered");
    expect(SOURCES.earth.verb).toBe("captured");
    expect(SOURCES.sun.verb).toBe("captured");
    expect(SOURCES.mymoon.instrument).toBe("NASA SVS");
    expect(SOURCES.moon.instrument).toBe("NASA SVS");
    // NOAA, not NASA: NASA built and launched DSCOVR, then handed operations to NOAA in 2015.
    // EPIC is the NASA instrument aboard it, so both get named.
    expect(SOURCES.earth.instrument).toBe("NOAA DSCOVR EPIC");
    expect(SOURCES.sun.instrument).toBe("NASA SDO HMI");
  });

  it("keeps every on-screen target under a full tile", () => {
    // Earth's target sits *below* its disc, like the Moon's and the Sun's — every frame is
    // scaled down to its target, and Earth's looser DSCOVR crop is scaled down the least.
    for (const source of IMAGE_SOURCES) {
      expect(SOURCES[source].target).toBeLessThan(1);
    }
    expect(SOURCES.mymoon.disc).toBe(0.95);
    expect(SOURCES.moon.disc).toBe(0.95);
    expect(SOURCES.earth.disc).toBe(0.84);
    expect(SOURCES.sun.disc).toBe(0.945);
    expect(SOURCES.mymoon.target).toBe(0.75);
    expect(SOURCES.moon.target).toBe(0.75);
    expect(SOURCES.earth.target).toBe(0.75);
    expect(SOURCES.sun.target).toBe(0.8);
  });

  it("ships mymoon alone as the enabled-by-default source", () => {
    expect(IMAGE_SOURCES.filter((s) => SOURCES[s].onByDefault)).toEqual(["mymoon"]);
  });

  it("marks only the sky tile as needing the observer's own frame", () => {
    expect(IMAGE_SOURCES.filter((s) => SOURCES[s].skyFrame)).toEqual(["mymoon"]);
  });

  it("gives mymoon its own debug row, separate from moon, and splits earth's two network calls", () => {
    expect(SOURCES.mymoon.debugRow).toEqual({ url: "mymoon", img: "mymoon" });
    expect(SOURCES.moon.debugRow).toEqual({ url: "moon", img: "moon" });
    expect(SOURCES.sun.debugRow).toEqual({ url: "sun", img: "sun" });
    expect(SOURCES.earth.debugRow).toEqual({ url: "earth-url", img: "earth-img" });
  });
});
