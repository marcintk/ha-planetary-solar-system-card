import { describe, expect, it, vi } from "vitest";
import { moonExtinctionTint, ViewingLocation } from "../../../src/card/viewing-location.js";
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

  // #178: real moonlight reddens near the horizon from crossing more atmosphere (extinction).
  // A night-sky sunElevDeg isolates the altitude-only behavior.
  const NIGHT_SUN_DEG = -20;
  const channelsOf = (rgba: string) => (rgba.match(/\d+/g) ?? []).slice(0, 3).map(Number);

  describe("moonExtinctionTint", () => {
    it.each([
      [90, "rgba(255, 255, 255, 1.00)"],
      [22, "rgba(255, 252, 243, 1.00)"],
      [10, "rgba(255, 246, 223, 1.00)"],
      [5, "rgba(255, 236, 194, 1.00)"],
      [0, "rgba(255, 188, 83, 1.00)"],
      [-10, "rgba(255, 188, 83, 1.00)"],
    ])("tints a night Moon at %s deg altitude as %s", (altitudeDeg, rgba) => {
      expect(moonExtinctionTint(altitudeDeg, NIGHT_SUN_DEG)).toBe(rgba);
    });

    it("loses green and blue steadily as the Moon gets lower, keeping red full", () => {
      const tints = [90, 45, 22, 10, 5, 2, 0].map((altitudeDeg) =>
        channelsOf(moonExtinctionTint(altitudeDeg, NIGHT_SUN_DEG))
      );
      tints.slice(1).forEach(([red, green, blue], i) => {
        const [, higherGreen, higherBlue] = tints[i] as number[];
        expect(red).toBe(255);
        expect(green).toBeLessThan(higherGreen as number);
        expect(blue).toBeLessThan(higherBlue as number);
      });
    });

    const alphaOf = (rgba: string) => rgba.match(/([\d.]+)\)$/)?.[1];

    it.each([-0.8333, 10])("is fully transparent with the Sun up, at %s deg", (sunElevDeg) => {
      expect(alphaOf(moonExtinctionTint(2, sunElevDeg))).toBe("0.00");
    });

    it("holds full strength, unchanged, once the Sun is 6 deg or more below the horizon", () => {
      const [atCivilDusk, deeper, night] = [-6, -12, -30].map((sunElevDeg) =>
        moonExtinctionTint(2, sunElevDeg)
      );
      expect(alphaOf(atCivilDusk as string)).toBe("1.00");
      expect(deeper).toBe(atCivilDusk);
      expect(night).toBe(atCivilDusk);
    });

    it("is part strength during civil twilight", () => {
      expect(alphaOf(moonExtinctionTint(2, -3))).toBe("0.42");
    });
  });
});

// The tint constants are built when the module loads, so load it again inside a test.
describe("viewing-location module constants", () => {
  it("builds the tint colour and twilight fade on load", async () => {
    vi.resetModules();
    const fresh = await import("../../../src/card/viewing-location.js");
    expect(fresh.moonExtinctionTint(5, -3)).toBe("rgba(255, 236, 194, 0.42)");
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
