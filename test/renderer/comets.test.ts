import { describe, expect, it } from "vitest";
import { COMETS } from "../../src/astronomy/comet-data.js";
import { calculateCometPosition } from "../../src/astronomy/orbital-mechanics.js";
import {
  computeCometVisualEllipse,
  renderCometBody,
  renderCometOrbit,
} from "../../src/renderer/comets.js";
import { renderSolarSystem } from "../../src/renderer/index.js";
import {
  auToRadius,
  CENTER,
  type EclipticViewDirection,
  orbitTransformMatrix,
  SVG_NS,
} from "../../src/renderer/svg-utils.js";
import { requireDefined } from "../../src/require-defined.js";

function createSvg() {
  return document.createElementNS(SVG_NS, "svg");
}

describe("computeCometVisualEllipse", () => {
  const halley = COMETS.find((c) => c.name === "Halley");

  it("returns aPx, bPx, cPx, ePx, and rotationDeg", () => {
    const result = computeCometVisualEllipse(requireDefined(halley));
    expect(result).toHaveProperty("aPx");
    expect(result).toHaveProperty("bPx");
    expect(result).toHaveProperty("cPx");
    expect(result).toHaveProperty("ePx");
    expect(result).toHaveProperty("rotationDeg");
  });

  it("bPx < aPx for an eccentric orbit", () => {
    const { aPx, bPx } = computeCometVisualEllipse(requireDefined(halley));
    expect(bPx).toBeLessThan(aPx);
    expect(aPx).toBeGreaterThan(0);
    expect(bPx).toBeGreaterThan(0);
  });

  it("ePx is between 0 and 1", () => {
    const { ePx } = computeCometVisualEllipse(requireDefined(halley));
    expect(ePx).toBeGreaterThan(0);
    expect(ePx).toBeLessThan(1);
  });

  it("rotationDeg matches longitude of perihelion", () => {
    const { rotationDeg } = computeCometVisualEllipse(requireDefined(halley));
    expect(rotationDeg).toBe(requireDefined(halley).longitudeOfPerihelion);
  });

  it("aPx² ≈ bPx² + cPx² (ellipse geometry)", () => {
    const { aPx, bPx, cPx } = computeCometVisualEllipse(requireDefined(halley));
    expect(aPx * aPx).toBeCloseTo(bPx * bPx + cPx * cPx, 5);
  });

  it("aphelion extends visibly beyond Neptune's pixel radius", () => {
    const { aPx, cPx } = computeCometVisualEllipse(requireDefined(halley));
    // Aphelion pixel distance from Sun (focus) = aPx + cPx
    const aphelionPx = aPx + cPx;
    const neptunePx = auToRadius(30.05);
    expect(aphelionPx).toBeGreaterThan(neptunePx);
  });

  it("exaggeration amplifies only the portion beyond Neptune", () => {
    const { aPx, cPx } = computeCometVisualEllipse(requireDefined(halley));
    const aphelionPx = aPx + cPx;
    const neptunePx = auToRadius(30.05);

    // Without exaggeration, the aphelion pixel distance would be auToRadius(a*(1+e))
    const rawAphelionPx = auToRadius(
      requireDefined(halley).semiMajorAxis * (1 + requireDefined(halley).eccentricity)
    );
    const rawExcess = rawAphelionPx - neptunePx;

    // With 4x exaggeration: exaggerated = neptunePx + rawExcess * 4
    const expectedAphelionPx = neptunePx + rawExcess * 4;
    // The actual aphelion from the visual ellipse should match
    expect(aphelionPx).toBeCloseTo(expectedAphelionPx, 1);
  });

  it("no exaggeration when aphelion is within Neptune's orbit", () => {
    // Create a hypothetical comet with aphelion inside Neptune
    const innerComet = {
      ...requireDefined(halley),
      semiMajorAxis: 5,
      eccentricity: 0.5,
      // aphelion = 5 * 1.5 = 7.5 AU, well within Neptune at 30.05 AU
    };
    const { aPx, cPx } = computeCometVisualEllipse(innerComet);
    const aphelionPx = aPx + cPx;
    const rawAphelionPx = auToRadius(innerComet.semiMajorAxis * (1 + innerComet.eccentricity));
    // Should match exactly — no exaggeration applied
    expect(aphelionPx).toBeCloseTo(rawAphelionPx, 2);
  });

  it("perihelion pixel distance is unchanged by exaggeration", () => {
    const { aPx, cPx } = computeCometVisualEllipse(requireDefined(halley));
    // Perihelion pixel distance from Sun (focus) = aPx - cPx
    const perihelionPx = aPx - cPx;
    const rawPerihelionPx = auToRadius(
      requireDefined(halley).semiMajorAxis * (1 - requireDefined(halley).eccentricity)
    );
    expect(perihelionPx).toBeCloseTo(rawPerihelionPx, 2);
  });
});

// Parses transform="matrix(a, b, c, d, e, f)" and reports whether a marker
// point lies on the drawn ellipse (rx=aPx, ry=bPx, local center 0,0).
function markerLiesOnEllipse(
  transform: string,
  aPx: number,
  bPx: number,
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
  const value = (localX / aPx) ** 2 + (localY / bPx) ** 2;
  return Math.abs(value - 1) < 1e-9;
}

describe("renderCometOrbit", () => {
  const halley = COMETS.find((c) => c.name === "Halley");

  it("appends an ellipse element to the SVG", () => {
    const svg = createSvg();
    renderCometOrbit(svg, requireDefined(halley), -1);

    const ellipse = svg.querySelector("ellipse");
    expect(ellipse).not.toBeNull();
    expect(svg.querySelector("path")).toBeNull();
  });

  it("ellipse is drawn at its own local origin (transform carries it to CENTER)", () => {
    const svg = createSvg();
    renderCometOrbit(svg, requireDefined(halley), -1);

    const ellipse = svg.querySelector("ellipse");
    expect(requireDefined(ellipse).getAttribute("cx")).toBe("0");
    expect(requireDefined(ellipse).getAttribute("cy")).toBe("0");
  });

  it("ellipse rx and ry match computeCometVisualEllipse", () => {
    const svg = createSvg();
    renderCometOrbit(svg, requireDefined(halley), -1);
    const { aPx, bPx } = computeCometVisualEllipse(requireDefined(halley));

    const ellipse = svg.querySelector("ellipse");
    expect(Number(requireDefined(ellipse).getAttribute("rx"))).toBeCloseTo(aPx, 2);
    expect(Number(requireDefined(ellipse).getAttribute("ry"))).toBeCloseTo(bPx, 2);
  });

  it("ellipse has dashed stroke styling", () => {
    const svg = createSvg();
    renderCometOrbit(svg, requireDefined(halley), -1);

    const ellipse = svg.querySelector("ellipse");
    expect(requireDefined(ellipse).getAttribute("stroke-dasharray")).toBe("4, 8");
    expect(requireDefined(ellipse).getAttribute("stroke-width")).toBe("1");
  });

  it("ellipse has no fill", () => {
    const svg = createSvg();
    renderCometOrbit(svg, requireDefined(halley), -1);

    const ellipse = svg.querySelector("ellipse");
    expect(requireDefined(ellipse).getAttribute("fill")).toBe("none");
  });

  it("ellipse transform is a matrix built from the focus shift and rotation", () => {
    const svg = createSvg();
    renderCometOrbit(svg, requireDefined(halley), -1);
    const { cPx, rotationDeg } = computeCometVisualEllipse(requireDefined(halley));

    const ellipse = svg.querySelector("ellipse");
    const transform = requireDefined(ellipse).getAttribute("transform");
    expect(transform).toBe(orbitTransformMatrix(cPx, rotationDeg, -1));
  });

  it.each<EclipticViewDirection>([-1, 1])(
    "comet body (from the same polar-focus formula the renderer uses) lands exactly on the drawn ellipse, eclipticViewDirection=%i",
    (eclipticViewDirection) => {
      const svg = createSvg();
      renderCometOrbit(svg, requireDefined(halley), eclipticViewDirection);
      const { aPx, bPx, ePx, rotationDeg } = computeCometVisualEllipse(requireDefined(halley));

      const ellipse = svg.querySelector("ellipse");
      const transform = requireDefined(ellipse).getAttribute("transform");

      const rotationRad = (rotationDeg * Math.PI) / 180;
      for (const trueAnomaly of [0, Math.PI / 4, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        const angle = trueAnomaly + rotationRad;
        const rPx = (aPx * (1 - ePx * ePx)) / (1 + ePx * Math.cos(trueAnomaly));
        const bodyX = CENTER + rPx * Math.cos(angle);
        const bodyY = CENTER + eclipticViewDirection * rPx * Math.sin(angle);
        expect(markerLiesOnEllipse(requireDefined(transform), aPx, bPx, bodyX, bodyY)).toBe(true);
      }
    }
  );

  it("works for all comets without error", () => {
    for (const comet of COMETS) {
      const svg = createSvg();
      renderCometOrbit(svg, comet, -1);
      expect(svg.querySelector("ellipse")).not.toBeNull();
    }
  });
});

describe("renderCometBody", () => {
  const halley = COMETS.find((c) => c.name === "Halley");
  const bodyX = 500;
  const bodyY = 300;
  const sunX = CENTER;
  const sunY = CENTER;

  it("renders the head as the soft unrotated sprite image (3d + day/night) plus the shared terminator path", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const tintRef = `url(#tint-${requireDefined(halley).color.replace(/[^a-z0-9]/gi, "")})`;
    const img = svg.querySelector(`use[filter="${tintRef}"]`);
    expect(img).not.toBeNull();
    expect(Number(requireDefined(img).getAttribute("x"))).toBeCloseTo(
      bodyX - requireDefined(halley).size,
      6
    );
    expect(Number(requireDefined(img).getAttribute("width"))).toBeCloseTo(
      2 * requireDefined(halley).size,
      6
    );
    expect(requireDefined(img).getAttribute("href")).toBe("#sphere-sprite");
    expect(
      requireDefined(svg.querySelector("defs symbol#sphere-sprite image")).getAttribute("href")
    ).toMatch(/^data:image\/png;base64,/);
    // soft sprite -> not rotated toward the Sun; the day/night comes from a terminator <path>.
    expect(requireDefined(img).getAttribute("transform")).toBeNull();
    expect(svg.querySelector("path")).not.toBeNull();
    expect(
      svg.querySelector(`defs filter#tint-${requireDefined(halley).color.slice(1)}`)
    ).not.toBeNull();
  });

  it("2d comet head: flat circle + the elliptical terminator wash pointing anti-sunward", () => {
    const svg = createSvg();
    // Comet placed cleanly to the right of the Sun; anti-sunward direction is +x.
    const cometX = sunX + 200;
    const cometY = sunY;
    renderCometBody(svg, cometX, cometY, requireDefined(halley), sunX, sunY, undefined, {
      sphere: false,
      dayNight: true,
    });

    const shadow = svg.querySelector("path");
    // in-hue dark wash, matching the 3d sprite's dark side (Halley's colour, 28% of it).
    expect(requireDefined(shadow).getAttribute("fill")).toBe(
      `color-mix(in srgb, ${requireDefined(halley).color} 28%, black)`
    );
    const xs = (
      requireDefined(requireDefined(shadow).getAttribute("d")).match(/-?\d+(?:\.\d+)?/g) ?? []
    ).map(Number);
    // first arc endpoints (the poles) sit at x = cometX
    expect(xs[0]).toBeCloseTo(cometX, 6);
    expect(xs[7]).toBeCloseTo(cometX, 6);

    const line = svg.querySelector("line");
    expect(Number(requireDefined(line).getAttribute("x2"))).toBeGreaterThan(cometX);
  });

  it("appends a tail line element", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const line = svg.querySelector("line");
    expect(line).not.toBeNull();
    expect(requireDefined(line).getAttribute("stroke-linecap")).toBe("round");
  });

  it("tail starts at comet position", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const line = svg.querySelector("line");
    expect(Number(requireDefined(line).getAttribute("x1"))).toBe(bodyX);
    expect(Number(requireDefined(line).getAttribute("y1"))).toBe(bodyY);
  });

  it("tail points away from the Sun", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const line = svg.querySelector("line");
    const x1 = Number(requireDefined(line).getAttribute("x1"));
    const y1 = Number(requireDefined(line).getAttribute("y1"));
    const x2 = Number(requireDefined(line).getAttribute("x2"));
    const y2 = Number(requireDefined(line).getAttribute("y2"));

    // Vector from Sun to comet body
    const sunToCometX = bodyX - sunX;
    const sunToCometY = bodyY - sunY;

    // Vector from comet body to tail end
    const tailDX = x2 - x1;
    const tailDY = y2 - y1;

    // Dot product should be positive (tail points away from Sun)
    const dot = sunToCometX * tailDX + sunToCometY * tailDY;
    expect(dot).toBeGreaterThan(0);
  });

  it("tail length uses comet tailLength when no dynamic length provided", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const line = svg.querySelector("line");
    const x2 = Number(requireDefined(line).getAttribute("x2"));
    const y2 = Number(requireDefined(line).getAttribute("y2"));

    const tailDX = x2 - bodyX;
    const tailDY = y2 - bodyY;
    const tailLen = Math.sqrt(tailDX * tailDX + tailDY * tailDY);
    expect(tailLen).toBeCloseTo(requireDefined(halley).tailLength, 1);
  });

  it("tail length uses dynamicTailLength when provided", () => {
    const svg = createSvg();
    const dynamicLen = 15;
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY, dynamicLen);

    const line = svg.querySelector("line");
    const x2 = Number(requireDefined(line).getAttribute("x2"));
    const y2 = Number(requireDefined(line).getAttribute("y2"));

    const tailDX = x2 - bodyX;
    const tailDY = y2 - bodyY;
    const tailLen = Math.sqrt(tailDX * tailDX + tailDY * tailDY);
    expect(tailLen).toBeCloseTo(dynamicLen, 1);
  });

  it("dynamicTailLength of 0 produces zero-length tail", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY, 0);

    const line = svg.querySelector("line");
    const x2 = Number(requireDefined(line).getAttribute("x2"));
    const y2 = Number(requireDefined(line).getAttribute("y2"));

    expect(x2).toBe(bodyX);
    expect(y2).toBe(bodyY);
  });

  it("appends a label with the comet name", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const text = svg.querySelector("text");
    expect(text).not.toBeNull();
    expect(requireDefined(text).textContent).toBe("Halley");
    expect(requireDefined(text).getAttribute("text-anchor")).toBe("middle");
  });

  it("label is positioned above the body", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const text = svg.querySelector("text");
    expect(Number(requireDefined(text).getAttribute("y"))).toBeLessThan(bodyY);
  });

  it("tail renders before the head, head before the label (DOM paint order)", () => {
    const svg = createSvg();
    renderCometBody(svg, bodyX, bodyY, requireDefined(halley), sunX, sunY);

    const children = Array.from(svg.children);
    const lineIdx = children.findIndex((el) => el.tagName === "line");
    const headIdx = children.findIndex((el) => el.tagName === "use");
    const textIdx = children.findIndex((el) => el.tagName === "text");
    expect(lineIdx).toBeGreaterThanOrEqual(0);
    expect(lineIdx).toBeLessThan(headIdx);
    expect(headIdx).toBeLessThan(textIdx);
  });

  it("handles comet at exact Sun position without error", () => {
    const svg = createSvg();
    renderCometBody(svg, CENTER, CENTER, requireDefined(halley), CENTER, CENTER);

    const line = svg.querySelector("line");
    expect(line).not.toBeNull();
    // Head still drawn; the sprite is always the soft, unrotated one.
    const head = svg.querySelector("use");
    expect(head).not.toBeNull();
    expect(requireDefined(head).getAttribute("transform")).toBeNull();
  });
});

describe("comets in renderSolarSystem integration", () => {
  it("positions array includes comet names", () => {
    const { positions } = renderSolarSystem(new Date("2026-03-15"));
    const cometNames = COMETS.map((c) => c.name);
    for (const name of cometNames) {
      const found = positions.find((p) => p.name === name);
      expect(found).toBeDefined();
      expect(requireDefined(found).x).toBeDefined();
      expect(requireDefined(found).y).toBeDefined();
      expect(requireDefined(found).color).toBeDefined();
    }
  });

  it("SVG contains comet orbit ellipses", () => {
    const { svg } = renderSolarSystem(new Date("2026-03-15"));
    const orbitEllipses = svg.querySelectorAll('ellipse[stroke-dasharray="4, 8"]');
    expect(orbitEllipses.length).toBe(COMETS.length);
  });

  it("SVG contains comet labels", () => {
    const { svg } = renderSolarSystem(new Date("2026-03-15"));
    const texts = Array.from(svg.querySelectorAll("text")).map((t) => t.textContent);
    for (const comet of COMETS) {
      expect(texts).toContain(comet.name);
    }
  });

  it("SVG contains comet tail lines", () => {
    const { svg } = renderSolarSystem(new Date("2026-03-15"));
    const tailLines = svg.querySelectorAll('line[stroke-linecap="round"]');
    expect(tailLines.length).toBeGreaterThanOrEqual(COMETS.length);
  });

  it("comet positions change with different dates", () => {
    const { positions: p1 } = renderSolarSystem(new Date("2024-01-01"));
    const { positions: p2 } = renderSolarSystem(new Date("2024-07-01"));

    const halley1 = p1.find((p) => p.name === "Halley");
    const halley2 = p2.find((p) => p.name === "Halley");
    const different =
      requireDefined(halley1).x !== requireDefined(halley2).x ||
      requireDefined(halley1).y !== requireDefined(halley2).y;
    expect(different).toBe(true);
  });

  it("comet tail length is at most comet.tailLength (capped at perihelion)", () => {
    const { svg } = renderSolarSystem(new Date("2026-03-15"));
    const tailLines = svg.querySelectorAll('line[stroke-linecap="round"]');
    const halley = COMETS.find((c) => c.name === "Halley");

    for (const line of tailLines) {
      const x1 = Number(line.getAttribute("x1"));
      const y1 = Number(line.getAttribute("y1"));
      const x2 = Number(line.getAttribute("x2"));
      const y2 = Number(line.getAttribute("y2"));
      const len = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
      expect(len).toBeLessThanOrEqual(requireDefined(halley).tailLength + 0.1);
    }
  });

  it("tail scales inversely with distance — farther from Sun means shorter tail", () => {
    // Halley is far from the Sun currently (large radius), so tail should be
    // shorter than the max tailLength
    const halley = COMETS.find((c) => c.name === "Halley");
    const { radius } = calculateCometPosition(requireDefined(halley), new Date("2026-03-15"));
    const perihelion =
      requireDefined(halley).semiMajorAxis * (1 - requireDefined(halley).eccentricity);

    // If comet is beyond perihelion, tail should be scaled down
    if (radius > perihelion * 1.1) {
      const { svg } = renderSolarSystem(new Date("2026-03-15"));
      const tailLines = svg.querySelectorAll('line[stroke-linecap="round"]');
      // At least one tail line should be shorter than max
      let foundShortTail = false;
      for (const line of tailLines) {
        const x1 = Number(line.getAttribute("x1"));
        const y1 = Number(line.getAttribute("y1"));
        const x2 = Number(line.getAttribute("x2"));
        const y2 = Number(line.getAttribute("y2"));
        const len = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
        if (len < requireDefined(halley).tailLength - 0.1) foundShortTail = true;
      }
      expect(foundShortTail).toBe(true);
    }
  });
});
