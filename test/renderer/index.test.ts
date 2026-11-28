import { describe, expect, it } from "vitest";
import {
  calculatePlanetOrbit,
  calculatePlanetPosition,
} from "../../src/astronomy/orbital-mechanics.js";
import { PLANETS } from "../../src/astronomy/planet-data.js";
import { HALO_VIEW_FRACTION } from "../../src/renderer/bodies.js";
import { renderSolarSystem } from "../../src/renderer/index.js";
import {
  CONE_ASTRONOMICAL,
  CONE_CIVIL,
  CONE_DAY,
  CONE_NAUTICAL,
  CONE_NIGHT,
  calculateObserverAngle,
} from "../../src/renderer/observer.js";
import { computePlanetVisualEllipse, packOrbitRadii } from "../../src/renderer/orbit-packing.js";
import { auToRadius, radiusFromAU, CENTER as SVG_CENTER } from "../../src/renderer/svg-utils.js";
import { requireDefined } from "../../src/require-defined.js";

function renderInto(container: HTMLDivElement, date: Date) {
  const { svg } = renderSolarSystem(date);
  container.appendChild(svg);
  return svg;
}

// Body position, tolerant of the two renderings bodies.ts produces: a plain
// <circle> for a body at CENTER (the Sun), or a lit half-disc <path> for an
// off-center body. For the path, the body centre is the midpoint of the two
// diameter endpoints in "M x1 y1 A r r 0 0 sweep x2 y2 Z".
// display:3d draws the body as a <use> of the shared #sphere-sprite symbol tinted by
// url(#tint-<hex>); display:2d keeps the flat <circle fill="#hex">.
const tintRef = (hex: string) => `url(#tint-${hex.replace(/[^a-z0-9]/gi, "")})`;
// A body's rendered element by colour, whichever form.
function bodyCircle(svg: SVGSVGElement | null, hex: string, extra = "") {
  return (
    requireDefined(svg).querySelector(`circle[fill="${hex}"]${extra}`) ||
    requireDefined(svg).querySelector(`use[filter="${tintRef(hex)}"]${extra}`)
  );
}
// Count of bodies drawn with a display:3d sprite.
const sphere3dCount = (svg: SVGSVGElement | null) =>
  Array.from(requireDefined(svg).querySelectorAll("use")).filter((im) =>
    (im.getAttribute("filter") || "").startsWith("url(#tint-")
  ).length;

function bodyPos(svg: SVGSVGElement | null, hex: string) {
  const circle = bodyCircle(svg, hex);
  if (circle) {
    if (circle.tagName === "use") {
      const r = Number(circle.getAttribute("width")) / 2;
      return {
        cx: Number(circle.getAttribute("x")) + r,
        cy: Number(circle.getAttribute("y")) + r,
      };
    }
    return { cx: Number(circle.getAttribute("cx")), cy: Number(circle.getAttribute("cy")) };
  }
  const path = requireDefined(svg).querySelector(`path[fill="${hex}"]`);
  const nums = requireDefined(
    requireDefined(requireDefined(path).getAttribute("d")).match(/-?\d+(\.\d+)?/g)
  ).map(Number);
  // nums = [x1, y1, r, r, 0, 0, sweep, x2, y2]
  return {
    cx: (requireDefined(nums[0]) + requireDefined(nums[7])) / 2,
    cy: (requireDefined(nums[1]) + requireDefined(nums[8])) / 2,
  };
}

// Returns the normalised dot product of the two edge vectors of a cone clip path.
// dot = cos(2 * halfAngle): value of -1 means 180° span; > -1 means wider.
function coneEdgeDot(svg: SVGSVGElement | null, clipId: string) {
  const path = requireDefined(svg).querySelector(`clipPath#${clipId} path`);
  if (!path) return null;
  const nums = requireDefined(requireDefined(path.getAttribute("d")).match(/[-\d.]+/g)).map(Number);
  const anchorX = nums[0],
    anchorY = nums[1];
  const leftX = nums[2],
    leftY = nums[3];
  const rightX = nums[9],
    rightY = nums[10];
  const lDX = requireDefined(leftX) - requireDefined(anchorX),
    lDY = requireDefined(leftY) - requireDefined(anchorY);
  const rDX = requireDefined(rightX) - requireDefined(anchorX),
    rDY = requireDefined(rightY) - requireDefined(anchorY);
  const lLen = Math.sqrt(lDX * lDX + lDY * lDY);
  const rLen = Math.sqrt(rDX * rDX + rDY * rDY);
  return (lDX * rDX + lDY * rDY) / (lLen * rLen);
}

describe("renderSolarSystem", () => {
  it("creates an SVG element inside the container", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(requireDefined(svg).getAttribute("viewBox")).toBe("0 0 800 800");
  });

  it("renders 8 orbit ellipses", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    // Orbits are dashed ellipses with stroke and no fill
    const orbitEllipses = requireDefined(svg).querySelectorAll(
      'ellipse[fill="none"][stroke-dasharray="5, 5"]'
    );
    expect(orbitEllipses.length).toBe(8);
  });

  it("renders Sun at center", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    // Sun is drawn at card centre (as a sprite <use> in the default 3d shade).
    expect(bodyCircle(svg, "#ffd700")).not.toBeNull();
    expect(bodyPos(svg, "#ffd700")).toEqual({ cx: 400, cy: 400 });
  });

  it("renders a single Sun halo behind (before) the Sun body in DOM order", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    const halo = requireDefined(svg).querySelector('circle[fill="url(#sun-halo)"]');
    const sun = bodyCircle(svg, "#ffd700");
    expect(halo).not.toBeNull();
    expect(sun).not.toBeNull();

    // Exactly one halo in the whole scene
    expect(requireDefined(svg).querySelectorAll('circle[fill="url(#sun-halo)"]').length).toBe(1);

    // Halo paints behind the Sun disc: it appears earlier in document order
    const following =
      requireDefined(halo).compareDocumentPosition(requireDefined(sun)) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    expect(following).toBeTruthy();
  });

  it("default shade: every body is drawn as a tinted Lambert sprite", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));
    const svg = container.querySelector("svg");

    // One tint filter def per distinct body colour (deduped).
    const defIds = new Set(
      Array.from(requireDefined(svg).querySelectorAll('defs filter[id^="tint-"]')).map((g) =>
        g.getAttribute("id")
      )
    );
    expect(defIds.size).toBeGreaterThanOrEqual(8);

    // 8 planets + Moon + Halley head = 10 sprite <use>s (the Sun is a flat disc).
    expect(sphere3dCount(svg)).toBe(10);
  });

  describe("shade options", () => {
    const DATE = new Date("2026-02-14");
    // 2d day/night terminator paths: an in-hue `color-mix(... black)` wash.
    const dayNightPaths = (svg: SVGSVGElement) =>
      Array.from(svg.querySelectorAll("path")).filter((p) =>
        (p.getAttribute("fill") || "").startsWith("color-mix(in srgb,")
      );

    it("{ sphere: false, dayNight: false } — flat discs, no halo, no sphere gradients, no Saturn band", () => {
      const { svg } = renderSolarSystem(DATE, "north", null, {}, false, {
        sphere: false,
        dayNight: false,
      });
      expect(svg.querySelector("#sun-halo-glow")).toBeNull();
      expect(svg.querySelector('defs filter[id^="tint-"]')).toBeNull();
      expect(sphere3dCount(svg)).toBe(0);
      expect(dayNightPaths(svg).length).toBe(0);
      expect(svg.querySelector('circle[clip-path="url(#saturn-shadow)"]')).toBeNull();
    });

    it("{ sphere: true, dayNight: false } — balls only: 11 sphere-gradient discs, but no halo / day-night / band", () => {
      const { svg } = renderSolarSystem(DATE, "north", null, {}, false, {
        sphere: true,
        dayNight: false,
      });
      expect(svg.querySelector('defs filter[id^="tint-"]')).not.toBeNull();
      expect(sphere3dCount(svg)).toBe(10);
      expect(svg.querySelector("#sun-halo-glow")).toBeNull();
      expect(dayNightPaths(svg).length).toBe(0);
      expect(svg.querySelector('circle[clip-path="url(#saturn-shadow)"]')).toBeNull();
    });

    it("{ sphere: false, dayNight: true } — day/night only: halo + Saturn band + terminator paths, no sphere gradients", () => {
      const { svg } = renderSolarSystem(DATE, "north", null, {}, false, {
        sphere: false,
        dayNight: true,
      });
      expect(svg.querySelector("#sun-halo-glow")).not.toBeNull();
      expect(svg.querySelector('circle[clip-path="url(#saturn-shadow)"]')).not.toBeNull();
      expect(dayNightPaths(svg).length).toBeGreaterThan(0);
      expect(svg.querySelector('defs filter[id^="tint-"]')).toBeNull();
      expect(sphere3dCount(svg)).toBe(0);
    });

    it("default (omitted) — everything on: halo, 10 soft sprites, Saturn band, one terminator wash per off-centre body", () => {
      const { svg } = renderSolarSystem(DATE);
      expect(svg.querySelector("#sun-halo-glow")).not.toBeNull();
      expect(sphere3dCount(svg)).toBe(10);
      expect(svg.querySelector('circle[clip-path="url(#saturn-shadow)"]')).not.toBeNull();
      // 3d + shading now shares the 2D path: one standalone wash <path> per off-centre body.
      expect(dayNightPaths(svg).length).toBe(10);
      // sprites are the soft (unrotated) sprite — none carry a rotate() transform.
      const rotated = Array.from(svg.querySelectorAll("use")).filter((im) =>
        (im.getAttribute("transform") || "").startsWith("rotate(")
      );
      expect(rotated.length).toBe(0);
    });
  });

  it("renders planet and Moon labels", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    const texts = Array.from(requireDefined(svg).querySelectorAll("text")).map(
      (t) => t.textContent
    );
    expect(texts).toContain("Earth");
    expect(texts).toContain("Mars");
    expect(texts).toContain("Neptune");
    expect(texts).toContain("Moon");
  });

  it("renders AU distance labels on vertical axis in top/bottom pairs", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    const auLabels = Array.from(requireDefined(svg).querySelectorAll("text")).filter((t) =>
      t.textContent.endsWith(" AU")
    );

    // 8 planets × 2 labels (top + bottom) = 16 AU labels
    expect(auLabels.length).toBe(16);

    // All labels should be offset right of x=400 (vertical season line)
    for (const label of auLabels) {
      expect(Number(label.getAttribute("x"))).toBeGreaterThan(400);
      expect(label.getAttribute("text-anchor")).toBe("start");
      // No rotation transform should be applied
      expect(label.getAttribute("transform")).toBeNull();
    }

    // Labels are appended in PLANETS order, top then bottom per planet —
    // each pair should straddle CENTER=400 (the ring is drawn with the
    // Sun's focus, always inside the ellipse, so it always crosses the
    // vertical axis both above and below center).
    for (let i = 0; i < auLabels.length; i += 2) {
      const topY = Number(requireDefined(auLabels[i]).getAttribute("y"));
      const bottomY = Number(requireDefined(auLabels[i + 1]).getAttribute("y"));
      expect(topY).toBeLessThan(400);
      expect(bottomY).toBeGreaterThan(400);
    }
  });

  it("returns svg element without appending to container", () => {
    const { svg } = renderSolarSystem(new Date("2026-02-14"));
    expect(svg).not.toBeNull();
    expect(svg.tagName).toBe("svg");
  });

  it("renders single visibility cone (180°) at Earth's position", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14T12:00:00"));

    const svg = container.querySelector("svg");
    const clip = requireDefined(svg).querySelector("clipPath#sky-clip");
    expect(clip).not.toBeNull();
    expect(requireDefined(svg).querySelector("clipPath#sky-clip-outer")).toBeNull();
    expect(requireDefined(svg).querySelector("clipPath#sky-clip-inner")).toBeNull();

    // Clip path contains a wedge
    const path = requireDefined(clip).querySelector("path");
    expect(path).not.toBeNull();
    expect(requireDefined(path).getAttribute("d")).toMatch(/^M .+ L .+ A .+ Z$/);

    // 90° half-angle → large-arc-flag=1
    expect(requireDefined(path).getAttribute("d")).toMatch(/A \d+ \d+ 0 1 1/);
  });

  it("cone uses day colour when Sun is above horizon", () => {
    const container = document.createElement("div");
    // Noon: observer faces Sun, elevation ≈ +90°
    renderInto(container, new Date("2026-02-14T12:00:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_DAY);
  });

  it("cone uses astronomical colour when Sun is deep in twilight (5 AM, ≈ −15°)", () => {
    const container = document.createElement("div");
    // 5 AM: elevation ≈ -15° — in the astronomical twilight phase
    renderInto(container, new Date("2026-02-14T05:00:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_ASTRONOMICAL);
  });

  it("cone rendered during full night", () => {
    const container = document.createElement("div");
    // Midnight: observer faces away from Sun, elevation ≈ -90°
    renderInto(container, new Date("2026-02-14T00:00:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_NIGHT);
  });

  it("twilight cone half-angle expands beyond 90° as Sun descends below horizon", () => {
    const container = document.createElement("div");
    // 5AM: elevation ≈ -15° → half-angle ≈ 105°, cone spans ~210°
    renderInto(container, new Date("2026-02-14T05:00:00"));

    const svg = container.querySelector("svg");
    const dot = coneEdgeDot(svg, "sky-clip");
    expect(dot).not.toBeNull();
    expect(dot).toBeGreaterThan(-0.9); // clearly wider than 180°
  });

  it("day cone half-angle is exactly 90° (180° span)", () => {
    const container = document.createElement("div");
    // Noon: elevation ≈ +90° → half-angle exactly 90°
    renderInto(container, new Date("2026-02-14T12:00:00"));

    const svg = container.querySelector("svg");
    const path = requireDefined(svg).querySelector("clipPath#sky-clip path");
    const nums = requireDefined(
      requireDefined(requireDefined(path).getAttribute("d")).match(/[-\d.]+/g)
    ).map(Number);
    const anchorX = nums[0],
      anchorY = nums[1];
    const leftX = nums[2],
      leftY = nums[3];
    const rightX = nums[9],
      rightY = nums[10];

    const leftDX = requireDefined(leftX) - requireDefined(anchorX),
      leftDY = requireDefined(leftY) - requireDefined(anchorY);
    const rightDX = requireDefined(rightX) - requireDefined(anchorX),
      rightDY = requireDefined(rightY) - requireDefined(anchorY);
    const leftLen = Math.sqrt(leftDX * leftDX + leftDY * leftDY);
    const rightLen = Math.sqrt(rightDX * rightDX + rightDY * rightDY);
    const dot = (leftDX * rightDX + leftDY * rightDY) / (leftLen * rightLen);
    expect(dot).toBeCloseTo(-1, 3); // exactly 180° span
  });

  it("cone uses day colour at exactly 0° elevation (horizon crossing)", () => {
    const container = document.createElement("div");
    // 6AM: observer perpendicular to Sun direction → elevation exactly 0°
    renderInto(container, new Date("2026-02-14T06:00:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_DAY);
  });

  it("cone uses astronomical colour near the -18° twilight/night boundary", () => {
    const container = document.createElement("div");
    // 4:49 AM: elevation ≈ -17.75° — just inside the twilight zone (> -18°), astronomical phase
    renderInto(container, new Date("2026-02-14T04:49:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_ASTRONOMICAL);
  });

  it("civil cone fill — warm colour during civil twilight (0° to -6°)", () => {
    const container = document.createElement("div");
    // 5:45 AM: elevation ≈ -3.75° — civil twilight phase
    renderInto(container, new Date("2026-02-14T05:45:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_CIVIL);
    // Cone wider than 180° (half-angle > 90°) but less than 96°
    const dot = coneEdgeDot(svg, "sky-clip");
    expect(dot).toBeGreaterThan(-1);
    expect(dot).toBeLessThan(Math.cos((192 * Math.PI) / 180));
  });

  it("nautical cone fill — cool colour during nautical twilight (-6° to -12°)", () => {
    const container = document.createElement("div");
    // 5:24 AM: elevation ≈ -9° — nautical twilight phase
    renderInto(container, new Date("2026-02-14T05:24:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_NAUTICAL);
    // Half-angle ≈ 99° → dot ≈ cos(198°) ≈ -0.951
    const dot = coneEdgeDot(svg, "sky-clip");
    expect(dot).toBeCloseTo(Math.cos((198 * Math.PI) / 180), 1);
  });

  it("astronomical cone fill — deep indigo during astronomical twilight (-12° to -18°)", () => {
    const container = document.createElement("div");
    // 5:00 AM: elevation ≈ -15° — astronomical twilight phase
    renderInto(container, new Date("2026-02-14T05:00:00"));

    const svg = container.querySelector("svg");
    const cone = requireDefined(svg).querySelector('circle[clip-path="url(#sky-clip)"]');
    expect(cone).not.toBeNull();
    expect(requireDefined(cone).getAttribute("fill")).toBe(CONE_ASTRONOMICAL);
    // Half-angle ≈ 105° → dot ≈ cos(210°) ≈ -0.866
    const dot = coneEdgeDot(svg, "sky-clip");
    expect(dot).toBeCloseTo(Math.cos((210 * Math.PI) / 180), 1);
  });

  it("colors.cone_* overrides the cone fill for each twilight band", () => {
    const overrides = {
      cone_day: "#111111",
      cone_twilight_civil: "#222222",
      cone_twilight_nautical: "#333333",
      cone_twilight_astronomical: "#444444",
      cone_night: "#555555",
    };
    const cases: [Date, string][] = [
      [new Date("2026-02-14T06:00:00"), overrides.cone_day],
      [new Date("2026-02-14T05:45:00"), overrides.cone_twilight_civil],
      [new Date("2026-02-14T05:24:00"), overrides.cone_twilight_nautical],
      [new Date("2026-02-14T05:00:00"), overrides.cone_twilight_astronomical],
      [new Date("2026-02-14T00:00:00"), overrides.cone_night],
    ];
    for (const [date, expectedFill] of cases) {
      const { svg } = renderSolarSystem(date, "north", null, overrides);
      const cone = svg.querySelector('circle[clip-path="url(#sky-clip)"]');
      expect(requireDefined(cone).getAttribute("fill")).toBe(expectedFill);
    }
  });

  it("only one twilight cone present in SVG per render", () => {
    const container = document.createElement("div");
    // 5:00 AM: elevation ≈ -15° (astronomical phase)
    renderInto(container, new Date("2026-02-14T05:00:00"));

    const svg = container.querySelector("svg");
    const fills = Array.from(requireDefined(svg).querySelectorAll("circle[clip-path]")).map((c) =>
      c.getAttribute("fill")
    );
    expect(fills).toContain(CONE_ASTRONOMICAL);
    expect(fills).not.toContain(CONE_CIVIL);
    expect(fills).not.toContain(CONE_NAUTICAL);
    expect(fills).not.toContain(CONE_DAY);
  });

  it("no twilight cones present during full daytime", () => {
    const container = document.createElement("div");
    // Noon: elevation ≈ +90°
    renderInto(container, new Date("2026-02-14T12:00:00"));

    const svg = container.querySelector("svg");
    const fills = Array.from(requireDefined(svg).querySelectorAll("circle[clip-path]")).map((c) =>
      c.getAttribute("fill")
    );
    expect(fills).not.toContain(CONE_CIVIL);
    expect(fills).not.toContain(CONE_NAUTICAL);
    expect(fills).not.toContain(CONE_ASTRONOMICAL);
  });

  it("no twilight cones present during full night", () => {
    const container = document.createElement("div");
    // Midnight: elevation ≈ -90°
    renderInto(container, new Date("2026-02-14T00:00:00"));

    const svg = container.querySelector("svg");
    const fills = Array.from(requireDefined(svg).querySelectorAll("circle[clip-path]")).map((c) =>
      c.getAttribute("fill")
    );
    expect(fills).not.toContain(CONE_CIVIL);
    expect(fills).not.toContain(CONE_NAUTICAL);
    expect(fills).not.toContain(CONE_ASTRONOMICAL);
  });

  it("renders horizon boundary line for all light conditions", () => {
    const dates = [
      new Date("2026-02-14T12:00:00"), // noon (day)
      new Date("2026-02-14T05:00:00"), // 5 AM (twilight)
      new Date("2026-02-14T00:00:00"), // midnight (night)
    ];

    for (const date of dates) {
      const container = document.createElement("div");
      renderInto(container, date);
      const svg = container.querySelector("svg");
      const horizonLine = requireDefined(svg).querySelector('line[stroke-dasharray="4, 4"]');
      expect(horizonLine).not.toBeNull();
      expect(requireDefined(horizonLine).getAttribute("style")).toBe(
        "stroke: color-mix(in srgb, currentColor 30%, transparent)"
      );
    }
  });

  it("day overlay covers observer's visible sky wedge", () => {
    const container = document.createElement("div");
    const date = new Date("2026-02-14T12:00:00");
    renderInto(container, date);

    const svg = container.querySelector("svg");
    const path = requireDefined(svg).querySelector("clipPath#sky-clip path");
    const d = requireDefined(path).getAttribute("d");
    expect(d).toBeTruthy();

    // Path should define a wedge: M (apex) L (left edge) A (arc to right edge) Z
    expect(d).toMatch(/^M .+ L .+ A .+ Z$/);
  });

  it("day overlay position changes with different dates", () => {
    const c1 = document.createElement("div");
    const c2 = document.createElement("div");
    renderInto(c1, new Date("2024-01-01T12:00:00"));
    renderInto(c2, new Date("2024-07-01T12:00:00"));

    const path1 = c1.querySelector("clipPath#sky-clip path");
    const path2 = c2.querySelector("clipPath#sky-clip path");
    expect(requireDefined(path1).getAttribute("d")).not.toBe(
      requireDefined(path2).getAttribute("d")
    );
  });

  it("day overlay covers observer's visible sky based on local time", () => {
    const earth = PLANETS.find((p) => p.name === "Earth");

    // Use noon — observer faces toward the Sun
    const container = document.createElement("div");
    const date = new Date("2026-02-14T12:00:00");
    renderInto(container, date);

    const earthAngle = calculatePlanetPosition(requireDefined(earth), date);
    const observerAngle = calculateObserverAngle(earthAngle, date);
    const path = container.querySelector("clipPath#sky-clip path");
    const d = requireDefined(path).getAttribute("d");

    // Parse the wedge path: M anchorX anchorY L leftX leftY A D D 0 large-arc sweep rightX rightY Z
    const nums = requireDefined(requireDefined(d).match(/[-\d.]+/g)).map(Number);
    const anchorX = nums[0];
    const anchorY = nums[1];
    const leftX = nums[2];
    const leftY = nums[3];
    // Arc params: rx(4) ry(5) x-rot(6) large-arc(7) sweep-flag(8) rightX(9) rightY(10)
    const rightX = nums[9];
    const rightY = nums[10];

    // Daytime always renders a full 90 half-angle (a flat half-plane), so
    // averaging the left/right edge points collapses to the anchor itself
    // (cos(90 degrees) ~ 0) - numerically degenerate, sign is float noise.
    // Check the wedge edges directly instead: each should sit exactly
    // 90 degrees from observerAngle (eclipticViewDirection flips Y, see
    // renderVisibilityCone in observer.ts).
    const normalizeAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const leftAngle = Math.atan2(
      -(requireDefined(leftY) - requireDefined(anchorY)),
      requireDefined(leftX) - requireDefined(anchorX)
    );
    const rightAngle = Math.atan2(
      -(requireDefined(rightY) - requireDefined(anchorY)),
      requireDefined(rightX) - requireDefined(anchorX)
    );
    expect(normalizeAngle(leftAngle - observerAngle)).toBeCloseTo(Math.PI / 2, 5);
    expect(normalizeAngle(rightAngle - observerAngle)).toBeCloseTo(-Math.PI / 2, 5);
  });

  it("renders Saturn with dual concentric rings", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    // Saturn's rings are two stroke-only circles with Saturn's ring color (no dasharray)
    const ringCircles = requireDefined(svg).querySelectorAll(
      'circle[stroke="#e2c58c"][opacity="0.8"]'
    );
    expect(ringCircles.length).toBe(2);

    const outerRing = ringCircles[0];
    expect(requireDefined(outerRing).getAttribute("stroke-width")).toBe("2");
    expect(requireDefined(outerRing).getAttribute("r")).toBe("23");

    const innerRing = ringCircles[1];
    expect(requireDefined(innerRing).getAttribute("stroke-width")).toBe("6");
    expect(requireDefined(innerRing).getAttribute("r")).toBe("18");

    // Inter-ring gap (outer inner edge - inner outer edge) should be minimal
    const outerInnerEdge = 19 - 2 / 2; // 18px
    const innerOuterEdge = 16 + 2 / 2; // 17px
    const interRingGap = outerInnerEdge - innerOuterEdge;
    expect(interRingGap).toBe(1);

    // Planet-to-ring gap should be ≥ 2× inter-ring gap
    const bodyRadius = 13; // Saturn rendered at half size (26/2)
    const innerInnerEdge = 16 - 2 / 2; // 15px
    const planetToRingGap = innerInnerEdge - bodyRadius;
    expect(planetToRingGap).toBeGreaterThanOrEqual(interRingGap * 2);

    // Ellipses belong to planet/comet orbits only (no Saturn ring ellipses)
    const planetOrbitEllipses = requireDefined(svg).querySelectorAll(
      'ellipse[stroke-dasharray="5, 5"]'
    );
    const cometEllipses = requireDefined(svg).querySelectorAll('ellipse[stroke-dasharray="4, 8"]');
    expect(requireDefined(svg).querySelectorAll("ellipse").length).toBe(
      planetOrbitEllipses.length + cometEllipses.length
    );

    // Saturn's core is rendered at half its data size (13px) — a sprite <use> whose
    // 26px box is that diameter.
    const saturnBody = bodyCircle(svg, "#e2c58c");
    expect(saturnBody).not.toBeNull();
    expect(requireDefined(saturnBody).getAttribute("width")).toBe("26");

    // Slice 2 (#199): Saturn's body-shadow is a band clipped to a rotated rect that
    // reaches from the body centre out to the ring edge — a <clipPath id="saturn-shadow">
    // holding one <rect>, plus a translucent clipped overlay circle at the ring radius.
    const shadowClip = requireDefined(svg).querySelector("clipPath#saturn-shadow");
    expect(shadowClip).not.toBeNull();
    expect(requireDefined(shadowClip).querySelectorAll("rect").length).toBe(1);

    const shadowOverlay = requireDefined(svg).querySelector(
      'circle[clip-path="url(#saturn-shadow)"]'
    );
    expect(shadowOverlay).not.toBeNull();
    expect(requireDefined(shadowOverlay).getAttribute("r")).toBe("24");
    expect(requireDefined(shadowOverlay).getAttribute("fill")).toBe(
      "color-mix(in srgb, #e2c58c 28%, black)"
    );
    const shadowOpacity = Number(requireDefined(shadowOverlay).getAttribute("fill-opacity"));
    expect(shadowOpacity).toBeGreaterThan(0);
    expect(shadowOpacity).toBeLessThan(1);
  });

  it("Saturn label renders above (after) both rings in SVG DOM order", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    const allElements = Array.from(requireDefined(svg).children);

    // Find Saturn's ring circles by ring color
    const rings = requireDefined(svg).querySelectorAll('circle[stroke="#e2c58c"][opacity="0.8"]');
    expect(rings.length).toBe(2);

    // Find Saturn's label text
    const saturnLabel = allElements.find(
      (el) => el.tagName === "text" && el.textContent === "Saturn"
    );
    expect(saturnLabel).not.toBeNull();

    // Label must come after both rings in DOM order
    const outerRingIdx = allElements.indexOf(requireDefined(rings[0]));
    const innerRingIdx = allElements.indexOf(requireDefined(rings[1]));
    const labelIdx = allElements.indexOf(requireDefined(saturnLabel));
    expect(labelIdx).toBeGreaterThan(outerRingIdx);
    expect(labelIdx).toBeGreaterThan(innerRingIdx);

    // Slice 2 (#199): the clipped body-shadow overlay sits between Saturn's rings
    // and its label — after the plain body circle and both ring circles, before the text.
    const saturnBody = bodyCircle(svg, "#e2c58c");
    expect(saturnBody).not.toBeNull();
    const shadowOverlay = requireDefined(svg).querySelector(
      'circle[clip-path="url(#saturn-shadow)"]'
    );
    expect(shadowOverlay).not.toBeNull();

    const bodyIdx = allElements.indexOf(requireDefined(saturnBody));
    const overlayIdx = allElements.indexOf(requireDefined(shadowOverlay));
    expect(overlayIdx).toBeGreaterThan(bodyIdx);
    expect(overlayIdx).toBeGreaterThan(outerRingIdx);
    expect(overlayIdx).toBeGreaterThan(innerRingIdx);
    expect(overlayIdx).toBeLessThan(labelIdx);
  });

  it("Saturn ring is centered on Saturn body", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    const { cx, cy } = bodyPos(svg, "#e2c58c");

    const rings = requireDefined(svg).querySelectorAll('circle[stroke="#e2c58c"][opacity="0.8"]');
    expect(rings.length).toBe(2);

    for (const ring of rings) {
      expect(Number(ring.getAttribute("cx"))).toBeCloseTo(cx, 6);
      expect(Number(ring.getAttribute("cy"))).toBeCloseTo(cy, 6);
    }

    // Slice 2 (#199): the shadow overlay circle is centered on Saturn's body too.
    const shadowOverlay = requireDefined(svg).querySelector(
      'circle[clip-path="url(#saturn-shadow)"]'
    );
    expect(shadowOverlay).not.toBeNull();
    expect(Number(requireDefined(shadowOverlay).getAttribute("cx"))).toBeCloseTo(cx, 6);
    expect(Number(requireDefined(shadowOverlay).getAttribute("cy"))).toBeCloseTo(cy, 6);
  });

  it("no other planets have ring elements", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    // Only Saturn should have ring-colored circles
    const ringCircles = requireDefined(svg).querySelectorAll(
      'circle[stroke="#e2c58c"][opacity="0.8"]'
    );
    expect(ringCircles.length).toBe(2); // Only Saturn's dual rings
    // Ellipses are planet/comet orbits only
    const planetOrbitEllipses2 = requireDefined(svg).querySelectorAll(
      'ellipse[stroke-dasharray="5, 5"]'
    );
    const cometEllipses2 = requireDefined(svg).querySelectorAll('ellipse[stroke-dasharray="4, 8"]');
    expect(requireDefined(svg).querySelectorAll("ellipse").length).toBe(
      planetOrbitEllipses2.length + cometEllipses2.length
    );

    // Slice 2 (#199): the saturn-shadow clip and its clipped overlay belong to Saturn
    // alone — exactly one of each in the whole scene.
    expect(requireDefined(svg).querySelectorAll("clipPath#saturn-shadow").length).toBe(1);
    expect(
      requireDefined(svg).querySelectorAll('circle[clip-path="url(#saturn-shadow)"]').length
    ).toBe(1);
  });

  it("renders Moon orbit as a dotted circle centered on Earth", () => {
    const container = document.createElement("div");
    const date = new Date("2026-02-14");
    renderInto(container, date);

    const svg = container.querySelector("svg");
    // Moon orbit: dashed circle drawn with the same stroke weight and dash pattern as
    // every other orbit (bodies.ts renderOrbit), so it does not read as a fainter ring.
    const moonOrbit = requireDefined(svg).querySelector('circle[stroke-dasharray="5, 5"]');
    expect(moonOrbit).not.toBeNull();
    expect(requireDefined(moonOrbit).getAttribute("r")).toBe("22");
    expect(requireDefined(moonOrbit).getAttribute("stroke-width")).toBe("1");
    expect(requireDefined(moonOrbit).getAttribute("style")).toContain(
      "color-mix(in srgb, currentColor 12%"
    );
    expect(requireDefined(moonOrbit).getAttribute("fill")).toBe("none");

    // Should be centered at Earth's position
    const earthCx = Number(requireDefined(moonOrbit).getAttribute("cx"));
    const earthCy = Number(requireDefined(moonOrbit).getAttribute("cy"));

    // Earth body should be at the same position
    const earthBody = bodyPos(svg, "#3f7fc4");
    expect(earthCx).toBeCloseTo(earthBody.cx, 0);
    expect(earthCy).toBeCloseTo(earthBody.cy, 0);
  });

  it("Moon orbit circle appears before Moon body in SVG order", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14"));

    const svg = container.querySelector("svg");
    const allElements = Array.from(requireDefined(svg).children);

    // Moon orbit: the dashed circle, sharing the standard "5, 5" orbit pattern
    const moonOrbit = requireDefined(svg).querySelector('circle[stroke-dasharray="5, 5"]');
    expect(moonOrbit).not.toBeNull();

    // Moon body: plain grey circle (#c8c6c0), off-center body
    const moonBody = bodyCircle(svg, "#c8c6c0");
    expect(moonBody).not.toBeNull();

    const orbitIdx = allElements.indexOf(requireDefined(moonOrbit));
    const bodyIdx = allElements.indexOf(requireDefined(moonBody));
    expect(orbitIdx).toBeLessThan(bodyIdx);
  });

  it("renders different planet positions for different dates", () => {
    const c1 = document.createElement("div");
    const c2 = document.createElement("div");
    renderInto(c1, new Date("2024-01-01"));
    renderInto(c2, new Date("2024-07-01"));

    // Earth (blue) should be at different positions
    const earth1 = bodyPos(c1.querySelector("svg"), "#3f7fc4");
    const earth2 = bodyPos(c2.querySelector("svg"), "#3f7fc4");
    expect(earth1.cx).not.toBe(earth2.cx);
  });

  it("renders observer needle on Earth", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14T15:00:00"));

    const svg = container.querySelector("svg");
    const needle = requireDefined(svg).querySelector('line[stroke-width="2"][style*="color-mix"]');
    expect(needle).not.toBeNull();
    expect(requireDefined(needle).getAttribute("stroke-width")).toBe("2");
  });

  it("observer needle points in observer angle direction with length equal to Earth body radius", () => {
    const earth = PLANETS.find((p) => p.name === "Earth");
    const date = new Date("2026-02-14T06:00:00");
    const container = document.createElement("div");
    renderInto(container, date);

    const svg = container.querySelector("svg");
    const needle = requireDefined(svg).querySelector('line[stroke-width="2"][style*="color-mix"]');
    const x1 = Number(requireDefined(needle).getAttribute("x1"));
    const y1 = Number(requireDefined(needle).getAttribute("y1"));
    const x2 = Number(requireDefined(needle).getAttribute("x2"));
    const y2 = Number(requireDefined(needle).getAttribute("y2"));

    // Needle length should equal Earth's body radius (size = 10)
    const dx = x2 - x1;
    const dy = y2 - y1;
    const needleLength = Math.sqrt(dx * dx + dy * dy);
    expect(needleLength).toBeCloseTo(requireDefined(earth).size, 1);

    // The needle direction should match the observer angle (toward visible sky)
    const earthAngle = calculatePlanetPosition(requireDefined(earth), date);
    const observerAngle = calculateObserverAngle(earthAngle, date);

    const actualAngle = Math.atan2(-dy, dx); // SVG y is flipped
    const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const diff = Math.abs(norm(actualAngle) - norm(observerAngle));
    const angleDiff = Math.min(diff, 2 * Math.PI - diff);
    expect(angleDiff).toBeLessThan(0.01);
  });

  it("observer needle has a tip dot", () => {
    const container = document.createElement("div");
    renderInto(container, new Date("2026-02-14T12:00:00"));

    const svg = container.querySelector("svg");
    // Find the small dot at the needle tip (r=2, needle color)
    const dots = Array.from(requireDefined(svg).querySelectorAll("circle[r='2']")).filter((el) =>
      el.getAttribute("style")?.includes("color-mix")
    );
    expect(dots.length).toBe(1);
    expect(requireDefined(dots[0]).getAttribute("r")).toBe("2");
  });

  // Moved to the gallery strip in #140 — the orbiting moon marker stays, the phase disc
  // does not, so the solar view never draws the moon twice.
  it("does not render a moon phase indicator", () => {
    const { svg } = renderSolarSystem(new Date("2024-01-15T12:00:00Z"), "north", null, {}, false);
    expect(svg.querySelector("g.moon-phase-indicator")).toBeNull();
  });
});

describe("renderSolarSystem — Sun halo is zoom-aware (#199 slice 4)", () => {
  const DATE = new Date("2026-02-14");

  it("returns an updateHalo function", () => {
    const result = renderSolarSystem(DATE);
    expect(typeof result.updateHalo).toBe("function");
  });

  it("fresh render sizes the #sun-halo-glow circle to VIEW_SIZE * HALO_VIEW_FRACTION", () => {
    const { svg } = renderSolarSystem(DATE);
    const glow = svg.querySelector("#sun-halo-glow");
    expect(glow).not.toBeNull();
    expect(Number(requireDefined(glow).getAttribute("r"))).toBe(800 * HALO_VIEW_FRACTION);
  });

  it("updateHalo scales the glow radius to viewState.width * HALO_VIEW_FRACTION", () => {
    const { svg, updateHalo } = renderSolarSystem(DATE);
    const glow = svg.querySelector("#sun-halo-glow");

    updateHalo({ centerX: 400, centerY: 400, width: 320 });
    // Tightest zoom rung.
    expect(Number(requireDefined(glow).getAttribute("r"))).toBe(320 * HALO_VIEW_FRACTION);

    updateHalo({ centerX: 400, centerY: 400, width: 800 });
    expect(Number(requireDefined(glow).getAttribute("r"))).toBe(800 * HALO_VIEW_FRACTION);
  });

  it("updateHalo changes only the radius — the glow stays centred at 400,400", () => {
    const { svg, updateHalo } = renderSolarSystem(DATE);
    const glow = svg.querySelector("#sun-halo-glow");

    updateHalo({ centerX: 120, centerY: 700, width: 480 });
    expect(requireDefined(glow).getAttribute("cx")).toBe("400");
    expect(requireDefined(glow).getAttribute("cy")).toBe("400");
    expect(Number(requireDefined(glow).getAttribute("r"))).toBe(480 * HALO_VIEW_FRACTION);
  });

  it("updateHalo is a no-op (does not throw) when the glow circle is absent", () => {
    const result = renderSolarSystem(DATE);
    result.svg.querySelector("#sun-halo-glow")?.remove();
    expect(() => result.updateHalo({ centerX: 400, centerY: 400, width: 320 })).not.toThrow();
  });

  it("the halo still paints before the Sun body after updateHalo", () => {
    const { svg, updateHalo } = renderSolarSystem(DATE);
    updateHalo({ centerX: 400, centerY: 400, width: 320 });

    const halo = svg.querySelector("#sun-halo-glow");
    const sun = bodyCircle(svg, "#ffd700");
    expect(halo).not.toBeNull();
    expect(sun).not.toBeNull();
    const following =
      requireDefined(halo).compareDocumentPosition(requireDefined(sun)) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    expect(following).toBeTruthy();
  });
});

describe("renderSolarSystem ecliptic_view", () => {
  const DATE = new Date("2026-06-01");
  const CENTER = 400;

  function getEarthPosition(eclipticView: boolean | undefined) {
    const { positions } = renderSolarSystem(DATE, "north", null, {}, eclipticView);
    return positions.find((p) => p.name === "Earth");
  }

  it("planet Y-coordinates mirror around CENTER when flipped", () => {
    const normal = getEarthPosition(false);
    const flipped = getEarthPosition(true);
    expect(requireDefined(normal).x).toBeCloseTo(requireDefined(flipped).x, 3);
    expect(requireDefined(normal).y + requireDefined(flipped).y).toBeCloseTo(2 * CENTER, 3);
  });

  it("default (eclipticView=false) places planet at CENTER - radius*sin(angle)", () => {
    const earth = PLANETS.find((p) => p.name === "Earth");
    const earthIndex = PLANETS.indexOf(requireDefined(earth));
    const { angle, trueAnomaly } = calculatePlanetOrbit(requireDefined(earth), DATE);
    const packedOffset =
      requireDefined(packOrbitRadii(PLANETS)[earthIndex]) - auToRadius(requireDefined(earth).au);
    const { aPx, ePx } = computePlanetVisualEllipse(requireDefined(earth), packedOffset);
    const radius = (aPx * (1 - ePx * ePx)) / (1 + ePx * Math.cos(trueAnomaly));
    const { positions } = renderSolarSystem(DATE, "north", null, {}, false);
    const pos = positions.find((p) => p.name === "Earth");
    expect(requireDefined(pos).y).toBeCloseTo(CENTER - radius * Math.sin(angle), 5);
  });

  it("flipped view produces a different Y for a planet not on the equator", () => {
    const normal = getEarthPosition(false);
    const flipped = getEarthPosition(true);
    // Only equal if sin(angle) == 0 (planet on X-axis), extremely unlikely
    if (Math.abs(requireDefined(normal).y - CENTER) > 0.5) {
      expect(requireDefined(normal).y).not.toBeCloseTo(requireDefined(flipped).y, 1);
    }
  });
});

// Parses transform="matrix(a, b, c, d, e, f)" and reports whether a marker
// point lies on the drawn ellipse (rx, ry, local center 0,0).
function markerLiesOnDrawnEllipse(
  transform: string,
  rx: number,
  ry: number,
  markerX: number,
  markerY: number
): boolean {
  const [a, b, c, d, e, f] = transform
    .replace(/matrix\(|\)/g, "")
    .split(",")
    .map(Number);
  const det = requireDefined(a) * requireDefined(d) - requireDefined(b) * requireDefined(c);
  const px = markerX - requireDefined(e);
  const py = markerY - requireDefined(f);
  const localX = (requireDefined(d) * px - requireDefined(c) * py) / det;
  const localY = (-requireDefined(b) * px + requireDefined(a) * py) / det;
  const value = (localX / rx) ** 2 + (localY / ry) ** 2;
  return Math.abs(value - 1) < 1e-9;
}

describe("renderSolarSystem — planet markers stay on their drawn orbit ellipse (#94)", () => {
  const dates = [
    new Date("2024-01-01"),
    new Date("2024-04-15"),
    new Date("2025-09-01"),
    new Date("2026-02-14"),
  ];

  it.each([
    ["north (ecliptic_view: north / default)", false],
    ["south (ecliptic_view: south)", true],
  ])("every planet marker lies exactly on its drawn orbit ellipse — %s", (_label, eclipticView) => {
    for (const date of dates) {
      const { svg, positions } = renderSolarSystem(date, "north", null, {}, eclipticView);
      const orbitEllipses = Array.from(
        svg.querySelectorAll('ellipse[fill="none"][stroke-dasharray="5, 5"]')
      );
      expect(orbitEllipses.length).toBe(PLANETS.length);

      for (const planet of PLANETS) {
        // renderSolarSystem draws orbit ellipses in PLANETS order, so match
        // each planet to its ellipse by index rather than duplicating the
        // renderer's ellipse math here.
        const ellipseEl = orbitEllipses[PLANETS.indexOf(planet)];
        const rx = Number(requireDefined(ellipseEl).getAttribute("rx"));
        const ry = Number(requireDefined(ellipseEl).getAttribute("ry"));
        const transform = requireDefined(ellipseEl).getAttribute("transform");
        const pos = positions.find((p) => p.name === planet.name);
        expect(
          markerLiesOnDrawnEllipse(
            requireDefined(transform),
            rx,
            ry,
            requireDefined(pos).x,
            requireDefined(pos).y
          )
        ).toBe(true);
      }
    }
  });
});

// Samples the drawn ellipse (rx, ry, local center 0,0, given transform) and
// returns the shortest distance from (x, y) to any point on it.
function distanceToDrawnEllipse(
  transform: string,
  rx: number,
  ry: number,
  x: number,
  y: number
): number {
  const [a, b, c, d, e, f] = transform
    .replace(/matrix\(|\)/g, "")
    .split(",")
    .map(Number);

  let minDist = Infinity;
  const STEPS = 2000;
  for (let i = 0; i < STEPS; i++) {
    const t = (2 * Math.PI * i) / STEPS;
    const localX = rx * Math.cos(t);
    const localY = ry * Math.sin(t);
    const px = requireDefined(a) * localX + requireDefined(c) * localY + requireDefined(e);
    const py = requireDefined(b) * localX + requireDefined(d) * localY + requireDefined(f);
    const dist = Math.hypot(px - x, py - y);
    if (dist < minDist) minDist = dist;
  }
  return minDist;
}

describe("renderSolarSystem — AU labels sit next to the drawn orbit ring (#94)", () => {
  it("every AU label sits within a few pixels of the drawn ellipse", () => {
    const date = new Date("2026-02-14");
    const { svg } = renderSolarSystem(date, "north", null, {}, false);

    const orbitEllipses = Array.from(
      svg.querySelectorAll('ellipse[fill="none"][stroke-dasharray="5, 5"]')
    );
    const auLabels = Array.from(svg.querySelectorAll('text[font-size="9"]'));
    expect(auLabels.length).toBe(PLANETS.length * 2);

    // Labels sit LABEL_OFFSET=3px right of the ring and (top: 3px above,
    // bottom: 3+6px below) for readability, so exact-on-ring isn't the
    // target — max designed offset is the bottom label's diagonal, ~9.5px.
    const LABEL_TOLERANCE_PX = 10;

    PLANETS.forEach((_planet, i) => {
      const ellipseEl = orbitEllipses[i];
      const rx = Number(requireDefined(ellipseEl).getAttribute("rx"));
      const ry = Number(requireDefined(ellipseEl).getAttribute("ry"));
      const transform = requireDefined(ellipseEl).getAttribute("transform");

      const [topLabel, bottomLabel] = auLabels.slice(i * 2, i * 2 + 2);
      for (const label of [topLabel, bottomLabel]) {
        const x = Number(requireDefined(label).getAttribute("x"));
        const y = Number(requireDefined(label).getAttribute("y"));
        const dist = distanceToDrawnEllipse(requireDefined(transform), rx, ry, x, y);
        expect(dist).toBeLessThanOrEqual(LABEL_TOLERANCE_PX);
      }
    });
  });

  // Mercury has by far the largest eccentricity (e≈0.206) and a non-trivial
  // longitudeOfPerihelion (≈77°), so its ring's top/bottom AU labels are the
  // clearest case where the old CENTER±semi-major-axis placement broke
  // (#94) — both showed "0.4 AU" regardless of hemisphere. Pin the fixed
  // behavior down for Mercury specifically, in both ecliptic_view settings.
  it.each([
    ["north (ecliptic_view: north / default)", false],
    ["south (ecliptic_view: south)", true],
  ])(
    "Mercury's top and bottom AU labels are distinct and match the ring — %s",
    (_label, eclipticView) => {
      const mercury = PLANETS.find((p) => p.name === "Mercury");
      const mercuryIndex = PLANETS.indexOf(requireDefined(mercury));
      const { svg } = renderSolarSystem(new Date("2026-02-14"), "north", null, {}, eclipticView);

      const orbitEllipses = Array.from(
        svg.querySelectorAll('ellipse[fill="none"][stroke-dasharray="5, 5"]')
      );
      const auLabels = Array.from(svg.querySelectorAll('text[font-size="9"]'));
      const [topLabel, bottomLabel] = auLabels.slice(mercuryIndex * 2, mercuryIndex * 2 + 2);

      // Distinct values — the bug this test guards against printed the same
      // "0.4 AU" (Mercury's semi-major axis) on both sides.
      expect(requireDefined(topLabel).textContent).not.toBe(
        requireDefined(bottomLabel).textContent
      );

      // Both readings fall within Mercury's real perihelion/aphelion range.
      const perihelion = requireDefined(mercury).au * (1 - requireDefined(mercury).eccentricity);
      const aphelion = requireDefined(mercury).au * (1 + requireDefined(mercury).eccentricity);
      for (const label of [topLabel, bottomLabel]) {
        const shownAU = Number.parseFloat(requireDefined(label).textContent);
        expect(shownAU).toBeGreaterThanOrEqual(perihelion - 0.05);
        expect(shownAU).toBeLessThanOrEqual(aphelion + 0.05);
      }

      // Each label's printed value matches the ring's real distance from the
      // Sun at the exact point where the ring crosses the vertical axis — the
      // Sun's focus always maps to exactly (CENTER, CENTER) under the ring's
      // transform, so that crossing point can be solved independently here
      // rather than trusting the renderer's own computation.
      const ellipseEl = orbitEllipses[mercuryIndex];
      const rx = Number(requireDefined(ellipseEl).getAttribute("rx"));
      const ry = Number(requireDefined(ellipseEl).getAttribute("ry"));
      const transform = requireDefined(ellipseEl).getAttribute("transform");
      const [a, b, c, d, e, f] = requireDefined(transform)
        .replace(/matrix\(|\)/g, "")
        .split(",")
        .map(Number);
      const A = requireDefined(a) * rx;
      const B = requireDefined(c) * ry;
      const radius = Math.hypot(A, B);
      const phi = Math.atan2(B, A);
      const delta = Math.acos(Math.max(-1, Math.min(1, (SVG_CENTER - requireDefined(e)) / radius)));
      const crossings = [phi + delta, phi - delta].map((t) => {
        const localX = rx * Math.cos(t);
        const localY = ry * Math.sin(t);
        return {
          x: requireDefined(a) * localX + requireDefined(c) * localY + requireDefined(e),
          y: requireDefined(b) * localX + requireDefined(d) * localY + requireDefined(f),
        };
      });
      const [topCrossing, bottomCrossing] =
        requireDefined(crossings[0]).y <= requireDefined(crossings[1]).y
          ? crossings
          : [crossings[1], crossings[0]];

      const expectedTopAU = radiusFromAU(
        Math.hypot(
          requireDefined(topCrossing).x - SVG_CENTER,
          requireDefined(topCrossing).y - SVG_CENTER
        )
      );
      const expectedBottomAU = radiusFromAU(
        Math.hypot(
          requireDefined(bottomCrossing).x - SVG_CENTER,
          requireDefined(bottomCrossing).y - SVG_CENTER
        )
      );
      // Printed text is rounded to 1 decimal place, so allow that rounding.
      expect(Number.parseFloat(requireDefined(topLabel).textContent)).toBeCloseTo(expectedTopAU, 1);
      expect(Number.parseFloat(requireDefined(bottomLabel).textContent)).toBeCloseTo(
        expectedBottomAU,
        1
      );
    }
  );

  // Every AU label on a planet's ring must lie inside that planet's real
  // orbital distance range (perihelion..aphelion), give or take the 1-decimal
  // rounding of the printed text. Earth (labels read "1.5 AU", aphelion
  // ≈1.017) and Mars (labels ≈"3.0 AU", aphelion ≈1.666) are the clearest
  // outliers.
  it.each([["Earth"], ["Mars"]])(
    "%s's AU labels stay within its perihelion/aphelion range",
    (planetName) => {
      const planet = PLANETS.find((p) => p.name === planetName);
      const planetIndex = PLANETS.indexOf(requireDefined(planet));
      const { svg } = renderSolarSystem(new Date("2026-02-14"), "north", null, {}, false);

      const auLabels = Array.from(svg.querySelectorAll('text[font-size="9"]'));
      const [topLabel, bottomLabel] = auLabels.slice(planetIndex * 2, planetIndex * 2 + 2);

      const perihelion = requireDefined(planet).au * (1 - requireDefined(planet).eccentricity);
      const aphelion = requireDefined(planet).au * (1 + requireDefined(planet).eccentricity);
      for (const label of [topLabel, bottomLabel]) {
        const shownAU = Number.parseFloat(requireDefined(label).textContent);
        expect(shownAU).toBeGreaterThanOrEqual(perihelion - 0.05);
        expect(shownAU).toBeLessThanOrEqual(aphelion + 0.05);
      }
    }
  );
});
