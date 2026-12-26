import { describe, expect, it, vi } from "vitest";
import {
  moonExtinctionTint,
  skyLumaForElevation,
  ViewingLocation,
} from "../../../src/card/viewing-location.js";
import { DATES, MATRIX, SITES } from "../../toolkit/observer-matrix.js";

const LONDON = {
  config: { latitude: 51.5, longitude: -0.1, time_zone: "Europe/London", location_name: "London" },
};

describe("ViewingLocation", () => {
  describe("update", () => {
    it("reports a change the first time HA supplies a location", () => {
      const location = new ViewingLocation();
      expect(location.update(LONDON)).toBe(true);
      expect(location.data).toEqual({
        lat: 51.5,
        lon: -0.1,
        timezone: "Europe/London",
        zoneOverride: false,
      });
    });

    it("reports no change when the same location arrives again", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      expect(location.update(LONDON)).toBe(false);
    });

    it("reports a change when any one field moves", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      expect(
        location.update({ config: { ...LONDON.config, location_name: "Greater London" } })
      ).toBe(true);
      expect(location.name).toBe("Greater London");
    });

    it.each([
      ["latitude", 52],
      ["longitude", 1],
      ["time_zone", "Europe/Paris"],
    ])("reports a change when only %s moves", (field, value) => {
      const location = new ViewingLocation();
      location.update(LONDON);
      expect(location.update({ config: { ...LONDON.config, [field]: value } })).toBe(true);
    });

    it.each([{ latitude: 10 }, { longitude: 20 }])(
      "has no location with only half a coordinate: %o",
      (config) => {
        const location = new ViewingLocation();
        location.update({ config });
        expect(location.data).toBeNull();
      }
    );

    it("treats a hass object with no config as no location at all", () => {
      const location = new ViewingLocation();
      expect(location.update({})).toBe(false);
      expect(location.data).toBeNull();
      expect(location.name).toBeNull();
    });
  });

  describe("configure", () => {
    it("lets a configured location win per field, and flags the overridden zone", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      location.configure({ lat: -34.9, lon: -56.2, timezone: "America/Montevideo" }, "Montevideo");
      expect(location.data).toEqual({
        lat: -34.9,
        lon: -56.2,
        timezone: "America/Montevideo",
        zoneOverride: true,
      });
      expect(location.name).toBe("Montevideo");
    });

    it("keeps HA's own name when the override names no location", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      location.configure({ lat: -34.9, lon: -56.2, timezone: "America/Montevideo" }, null);
      expect(location.name).toBe("London");
    });

    it("falls back to UTC when neither HA nor the override names a zone", () => {
      const location = new ViewingLocation();
      location.update({ config: { latitude: 10, longitude: 20 } });
      expect(location.data?.timezone).toBe("UTC");
      expect(location.data?.zoneOverride).toBe(false);
    });
  });

  describe("hemisphere", () => {
    it("reads north above the equator and south below it", () => {
      const location = new ViewingLocation();
      expect(location.hemisphere).toBe("north");
      location.update(LONDON);
      expect(location.hemisphere).toBe("north");
      location.update({ config: { latitude: -33.9, longitude: 151.2 } });
      expect(location.hemisphere).toBe("south");
    });

    it("reads north on the equator itself", () => {
      const location = new ViewingLocation();
      location.update({ config: { latitude: 0, longitude: 20 } });
      expect(location.hemisphere).toBe("north");
    });

    it("follows the configured override, not HA's own latitude", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      location.configure({ lat: -34.9, lon: -56.2, timezone: "America/Montevideo" }, null);
      expect(location.hemisphere).toBe("south");
    });
  });

  describe("skyFrame", () => {
    // Geocentric and untinted is the honest frame to show when there is no observer to rotate or
    // redden for — not a rotation of zero that happens to look deliberate.
    it("returns the untinted geocentric frame with no location known", () => {
      const location = new ViewingLocation();
      expect(location.skyFrame(new Date("2026-03-05T12:00:00Z"))).toEqual({
        rotation: 0,
        belowHorizon: false,
        extinction: "rgba(0, 0, 0, 0)",
      });
    });

    it("rotates the frame into the observer's own sky", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      const frame = location.skyFrame(new Date("2026-03-05T22:00:00Z"));
      expect(frame.rotation).not.toBe(0);
      expect(Math.abs(frame.rotation)).toBeLessThanOrEqual(180);
    });

    it("reports the Moon below the horizon without treating it as a failure", () => {
      const location = new ViewingLocation();
      location.update(LONDON);
      // Sampled across a full day: at this latitude the Moon is up for part of it and down for
      // the rest, so both states must be reachable.
      const states = Array.from(
        { length: 24 },
        (_, hour) => location.skyFrame(new Date(Date.UTC(2026, 2, 5, hour))).belowHorizon
      );
      expect(states).toContain(true);
      expect(states).toContain(false);
    });
  });

  // Expected lumas are 0.299r + 0.587g + 0.114b of each anchor's sky colour, worked by hand.
  describe("skyLumaForElevation", () => {
    it.each([
      [-0.8333, 208], // Day, at sunset
      [-6, 105.725], // Civil Twilight
      [-12, 72.978], // Nautical Twilight
      [-18, 38.279], // Astronomical Twilight
    ])("reaches the anchor luma at %s deg", (elevDeg, luma) => {
      expect(skyLumaForElevation(elevDeg)).toBeCloseTo(luma, 3);
    });

    it.each([
      [-3.41665, 156.8625],
      [-9, 89.3515],
      [-15, 55.6285],
    ])("interpolates linearly between anchors at %s deg", (elevDeg, luma) => {
      expect(skyLumaForElevation(elevDeg)).toBeCloseTo(luma, 3);
    });

    it("holds the day luma above sunset", () => {
      expect(skyLumaForElevation(10)).toBeCloseTo(208, 3);
    });

    it("drops to the night luma below -18 deg", () => {
      expect(skyLumaForElevation(-18.01)).toBeCloseTo(5.869, 3);
      expect(skyLumaForElevation(-30)).toBeCloseTo(5.869, 3);
    });
  });

  // #178: real moonlight reddens/dims near the horizon from crossing more atmosphere
  // (extinction) — the tint's *hue* is driven by the Moon's own altitude, not the Sun's, so it's
  // the only colour layer on the sky photo. But its visible
  // *strength* isn't fully independent of the Sun: a bright sky washes the same tint out
  // (contrast fade, tested below), so a night-sky sunElevDeg is used here to isolate the
  // altitude-only behavior these tests are about.
  const NIGHT_SUN_DEG = -20;
  const strengthOf = (rgba: string) => Number.parseFloat(rgba.split(",")[3]);

  describe("moonExtinctionTint", () => {
    it("has no strength at the zenith", () => {
      expect(moonExtinctionTint(90, NIGHT_SUN_DEG)).toBe("rgba(255, 102, 26, 0.00)");
    });

    it("is at full strength right at the horizon, against a night sky", () => {
      expect(moonExtinctionTint(0, NIGHT_SUN_DEG)).toBe("rgba(255, 102, 26, 1.00)");
    });

    it("weakens monotonically as altitude climbs, steeply near the horizon", () => {
      const low = moonExtinctionTint(2, NIGHT_SUN_DEG);
      const mid = moonExtinctionTint(10, NIGHT_SUN_DEG);
      const high = moonExtinctionTint(30, NIGHT_SUN_DEG);
      expect(strengthOf(low)).toBeGreaterThan(strengthOf(mid));
      expect(strengthOf(mid)).toBeGreaterThan(strengthOf(high));
      // A well-up Moon reads as essentially white: negligible strength by 30deg.
      expect(strengthOf(high)).toBeLessThan(0.1);
    });

    it("stays essentially white for a Moon at typical viewing altitude", () => {
      // #178 originally shipped a curve that gave a real, well-up 22deg Moon roughly half
      // strength — visibly red when real observers report it reading white. This is the
      // regression test for that: a well-up Moon must stay close to colorless.
      expect(strengthOf(moonExtinctionTint(22, NIGHT_SUN_DEG))).toBeLessThan(0.05);
    });

    // Kasten & Young airmass at 5deg is 10.306, so 1 - exp(-0.004 * 9.306^2) = 0.29.
    it("follows the airmass curve at a low altitude", () => {
      expect(moonExtinctionTint(5, NIGHT_SUN_DEG)).toBe("rgba(255, 102, 26, 0.29)");
    });

    it("clamps rather than going negative below the horizon", () => {
      expect(moonExtinctionTint(-10, NIGHT_SUN_DEG)).toBe("rgba(255, 102, 26, 1.00)");
    });

    // Contrast fade: the same low Moon reads weaker against a brighter sky, because the sky's
    // own scattered light veils the tint (simultaneous contrast) rather than the Moon's true
    // color actually changing.
    it("fades a low Moon's tint toward zero as the sky brightens", () => {
      const night = strengthOf(moonExtinctionTint(2, NIGHT_SUN_DEG));
      const civilTwilight = strengthOf(moonExtinctionTint(2, -6));
      const day = strengthOf(moonExtinctionTint(2, 10));
      expect(night).toBeGreaterThan(civilTwilight);
      expect(civilTwilight).toBeGreaterThan(day);
      expect(day).toBe(0);
    });

    it("leaves the tint untouched at true night regardless of exact sun angle", () => {
      // Below -18deg the sky is as dark as it gets, so the fade must be flat too.
      expect(moonExtinctionTint(2, -19)).toBe(moonExtinctionTint(2, -25));
    });
  });
});

// The anchor and tint tables are built when the module loads, so load it again inside a test.
describe("viewing-location lookup tables", () => {
  it("builds the sky anchors and the tint colour on load", async () => {
    vi.resetModules();
    const fresh = await import("../../../src/card/viewing-location.js");
    const elevations = [10, -3.41665, -6, -9, -12, -15, -18];
    const lumas = [208, 156.8625, 105.725, 89.3515, 72.978, 55.6285, 38.279];
    elevations.forEach((elevDeg, i) => {
      expect(fresh.skyLumaForElevation(elevDeg)).toBeCloseTo(lumas[i] as number, 3);
    });
    expect(fresh.moonExtinctionTint(0, -20)).toBe("rgba(255, 102, 26, 1.00)");
  });
});

// The shared site × date matrix. No external ground truth — `skyFrame` is self-consistency
// only — but every canonical place and time must produce a well-formed frame, and both
// horizon states must be reachable across a day.
describe("ViewingLocation over the shared matrix", () => {
  const RGBA = /^rgba\(\d+, \d+, \d+, [\d.]+\)$/;

  it.each(Object.keys(SITES) as (keyof typeof SITES)[])(
    "%s: hemisphere follows latitude",
    (site) => {
      const location = new ViewingLocation();
      const { lat, lon, timezone } = SITES[site];
      location.configure({ lat, lon, timezone }, site);
      expect(location.hemisphere).toBe(lat >= 0 ? "north" : "south");
    }
  );

  it.each(MATRIX)("$site on $date: skyFrame stays well-formed across the day", ({ site, date }) => {
    const location = new ViewingLocation();
    const { lat, lon, timezone } = SITES[site];
    location.configure({ lat, lon, timezone }, site);

    const base = new Date(`${DATES[date]}T00:00:00Z`).getTime();
    for (let hour = 0; hour < 24; hour++) {
      const frame = location.skyFrame(new Date(base + hour * 3600000));
      expect(Number.isFinite(frame.rotation)).toBe(true);
      expect(Math.abs(frame.rotation)).toBeLessThanOrEqual(180);
      expect(frame.extinction).toMatch(RGBA);
      expect(typeof frame.belowHorizon).toBe("boolean");
    }
  });

  // Aggregate rather than per-row: at Trondheim near a solstice the Moon can stay below the
  // horizon for a whole canonical day, so "both states" is only guaranteed across the matrix.
  it("reaches both Moon-horizon states somewhere in the matrix", () => {
    const states = new Set<boolean>();
    for (const { site, date } of MATRIX) {
      const location = new ViewingLocation();
      const { lat, lon, timezone } = SITES[site];
      location.configure({ lat, lon, timezone }, site);
      const base = new Date(`${DATES[date]}T00:00:00Z`).getTime();
      for (let hour = 0; hour < 24; hour++) {
        states.add(location.skyFrame(new Date(base + hour * 3600000)).belowHorizon);
      }
    }
    expect(states).toEqual(new Set([true, false]));
  });
});
