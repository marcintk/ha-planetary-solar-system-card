import { getMoonSkyAngles } from "../astronomy/parallactic.js";
import { computeSolarElevationDeg, SUNSET_ELEVATION_DEG } from "../astronomy/solar-position.js";
import type { HASSConfig, Hemisphere, LocationData } from "../types.js";

// Sky brightness curve, anchored at the same elevation boundaries as getSkyMode()'s bands.
// Interpolated linearly between neighbors rather than snapped by band name — a real sky doesn't
// jump in brightness the instant the Sun crosses -6 deg.
type SkyAnchor = { elevDeg: number; luma: number };
const SKY_ANCHORS: readonly [SkyAnchor, ...SkyAnchor[]] = [
  { elevDeg: SUNSET_ELEVATION_DEG, luma: 208 }, // Day
  { elevDeg: -6, luma: 105.725 }, // Civil Twilight
  { elevDeg: -12, luma: 72.978 }, // Nautical Twilight
  { elevDeg: -18, luma: 38.279 }, // Astronomical Twilight
];

const NIGHT_LUMA = 5.869;

// Below -18 deg the Sun is far enough down that astronomical twilight has already given way to
// true night — a real, physically-defined boundary (unlike the twilight steps above it), so it
// stays a flat plateau rather than another interpolation zone.
export function skyLumaForElevation(elevDeg: number): number {
  let hi = SKY_ANCHORS[0];
  const elev = Math.min(elevDeg, hi.elevDeg);

  for (const lo of SKY_ANCHORS.slice(1)) {
    if (elev >= lo.elevDeg) {
      const t = (hi.elevDeg - elev) / (hi.elevDeg - lo.elevDeg);
      return hi.luma + t * (lo.luma - hi.luma);
    }
    hi = lo;
  }
  return NIGHT_LUMA;
}

// #178: a rising/setting Moon looks orange/red from crossing more atmosphere near the horizon
// (extinction) — a different phenomenon from twilight color: the tint itself is driven by the
// Moon's own altitude, not the Sun's. Its visible *strength* isn't fully independent of the Sun
// though — see the contrast-fade comment below moonExtinctionTint's ramp coefficient.
const MOON_EXTINCTION_RGB: readonly [number, number, number] = [0xff, 0x66, 0x1a];

// A first version of this used `(1 - sin(altitude))^1.5`, calibrated only by eye against two
// sample altitudes — it gave a real, well-up Moon at 22deg an alpha of 0.49, roughly half
// strength, when a Moon that high actually reads as close to white. Replaced with a curve
// grounded in the real physics of why a low Moon reddens at all.
//
// airmass(): Kasten & Young 1989 — how many atmospheres-worth of air a sightline crosses,
// stated to stay accurate all the way to the horizon (unlike the naive secant `1/sin(altitude)`,
// which diverges to infinity there instead of the true, refraction-limited ~38).
function airmass(altitudeDeg: number): number {
  const altDeg = Math.max(altitudeDeg, 0);
  const altRad = (altDeg * Math.PI) / 180;
  return 1 / (Math.sin(altRad) + 0.50572 * (altDeg + 6.07995) ** -1.6364);
}

// A second version used `1 - exp(-k * (airmass - 1))` directly, k picked from a real published
// differential-extinction coefficient (~0.15 mag/airmass) — physically grounded, but it still
// overstated things: a Moon at 22deg (airmass 2.6) came out at 0.22 strength, a visible cast on
// a Moon real observers report as reading white. The gap is that "magnitudes of physical
// extinction" and "how much a UI overlay should visibly recolor a photo" aren't the same scale
// — human color perception needs the airmass excess to build up well past the zenith baseline
// before it reads as anything at all, then catches up fast right near the horizon. Squaring the
// excess before the exponential is what buys that: it pushes the early/moderate range down much
// harder than the plain linear version while keeping the same near-total saturation at the
// horizon. The exponent is a perceptual calibration knob, not a cited constant the way the
// airmass formula above is.
const EXTINCTION_RAMP_COEFFICIENT = 0.004;

// The extinction color above is the Moon's true tint — unaffected by the Sun's position, since
// the reddening happens along the sightline to the Moon, not to the Sun. But how strongly that
// true tint actually *reads* to an observer does depend on the Sun: a bright sky floods the same
// sightline with scattered light (veiling luminance) and simultaneous-contrast perception further
// desaturates a tinted object seen against a bright field — the same reason a red filter looks
// vivid on a dark background and washed-out on a white one. Both effects fade the *visible*
// strength of the true tint toward the sky's own brightness, they don't change the tint itself —
// which is why this multiplies the strength computed above rather than feeding into it.

const DAY_LUMA = SKY_ANCHORS[0].luma;

// 0 at night (no veiling, full contrast against a dark sky) to 1 in full daylight (sky luminance
// swamps the Moon's own tint). Linear in luma rather than sun elevation directly, so it follows
// the brightness curve instead of re-deriving twilight bands.
function skyBrightnessFraction(sunElevDeg: number): number {
  const currentLuma = skyLumaForElevation(sunElevDeg);
  return Math.max(0, Math.min(1, (currentLuma - NIGHT_LUMA) / (DAY_LUMA - NIGHT_LUMA)));
}

/**
 * How strongly the Moon's own altitude should redden/dim it right now, as an rgba() string
 * whose alpha carries the strength — mix-blend-mode: color reads alpha as how much of the
 * backdrop's own hue survives, so a fading alpha is a fading tint rather than a second color
 * to mix by hand.
 *
 * `sunElevDeg` fades that strength toward zero as the sky brightens — see the contrast-fade
 * comment above. It does not gate the tint on its own: even a bright sky still shows *some*
 * extinction on a Moon right at the horizon, it just reads weaker than the same Moon would
 * against a dark one.
 */
export function moonExtinctionTint(altitudeDeg: number, sunElevDeg: number): string {
  const airmassExcess = airmass(altitudeDeg) - 1;
  const rawStrength = Math.max(
    0,
    Math.min(1, 1 - Math.exp(-EXTINCTION_RAMP_COEFFICIENT * airmassExcess ** 2))
  );
  const strength = rawStrength * (1 - skyBrightnessFraction(sunElevDeg));
  const [r, g, b] = MOON_EXTINCTION_RGB;
  return `rgba(${r}, ${g}, ${b}, ${strength.toFixed(2)})`;
}

// HASS and config.location update independently (hass setter vs. setConfig), so each source
// is kept as one grouped field rather than losing either one to an eager merge — `data` and
// `name` below resolve them on read, override winning per-field.
interface HassLocation {
  lat: number | null;
  lon: number | null;
  timezone: string | null;
  name: string | null;
}

interface LocationOverride {
  lat: number;
  lon: number;
  timezone: string;
}

/** How the Moon hangs in the observer's sky at one instant. */
export interface SkyFrame {
  /** Parallactic angle — how far to turn the geocentric render into this observer's view. */
  rotation: number;
  /** True when the Earth is in the way from here, so there is no Moon to show. */
  belowHorizon: boolean;
  /** How much the Moon's own altitude should redden/dim it right now — see moonExtinctionTint(). */
  extinction: string;
}

/**
 * Where the user is watching from, and what their sky looks like.
 *
 * Merges HA's own location with a `config.location` override, and answers the three questions
 * the card asks about the observer: where they are (`data`/`name`), which way their seasons run
 * (`hemisphere`), and how the Moon sits in their sky right now (`skyFrame`). Previously these
 * lived as six fields and two methods on the card element, which meant the merge rules and the
 * sky astronomy could only be exercised by mounting a custom element in jsdom.
 *
 * Named for the observer's position rather than "Observer", which renderer/observer.ts already
 * owns for the needle and the visibility cone drawn on the solar view.
 */
export class ViewingLocation {
  private _hass: HassLocation;
  private _override: LocationOverride | null;
  private _nameOverride: string | null;

  constructor() {
    this._hass = { lat: null, lon: null, timezone: null, name: null };
    this._override = null;
    this._nameOverride = null;
  }

  /**
   * Takes HA's own location. Returns whether anything actually moved, so the caller re-renders
   * on a real change rather than on every hass assignment — HA reassigns that property on every
   * state update in the whole system, which is far more often than the card's location changes.
   */
  update(hass: HASSConfig): boolean {
    const next: HassLocation = {
      lat: hass.config?.latitude ?? null,
      lon: hass.config?.longitude ?? null,
      timezone: hass.config?.time_zone || null,
      name: hass.config?.location_name || null,
    };
    const prev = this._hass;
    if (
      next.lat === prev.lat &&
      next.lon === prev.lon &&
      next.timezone === prev.timezone &&
      next.name === prev.name
    ) {
      return false;
    }
    this._hass = next;
    return true;
  }

  /** Applies `config.location` — already validated and zone-resolved by parseCardConfig. */
  configure(override: LocationOverride | null, nameOverride: string | null): void {
    this._override = override;
    this._nameOverride = nameOverride;
  }

  get data(): LocationData | null {
    const override = this._override;
    const lat = override?.lat ?? this._hass.lat;
    const lon = override?.lon ?? this._hass.lon;
    return lat != null && lon != null
      ? {
          lat,
          lon,
          timezone: override?.timezone ?? this._hass.timezone ?? "UTC",
          zoneOverride: override != null,
        }
      : null;
  }

  get name(): string | null {
    return this._nameOverride ?? this._hass.name;
  }

  // Derived rather than remembered: with no location known there is no hemisphere to report,
  // and north is the same default the card starts at. (The card used to cache the last
  // hemisphere it saw, so losing the location mid-session kept the old seasons on screen.)
  get hemisphere(): Hemisphere {
    return (this.data?.lat ?? 0) < 0 ? "south" : "north";
  }

  /**
   * How the Moon hangs in this observer's sky at `now`.
   *
   * Returns null-safe defaults when no location is known yet: an unrotated, untinted frame is
   * the geocentric one, which is the honest thing to show when there is no observer to rotate
   * or tint for.
   *
   * "Below horizon" isn't a failure — it means the Earth is in the way from here, which is
   * true on roughly half of any given hour's worth of nights, at every latitude, because the
   * Moon keeps its own hours rather than the Sun's — but it does mean there's nothing to show:
   * the caller leaves the image out rather than rendering a Moon that isn't in the sky.
   *
   * `now` is passed in rather than read here, so one render paints the tile, its tint and the
   * full-screen panel from a single instant instead of three slightly different ones.
   */
  skyFrame(now: Date): SkyFrame {
    const location = this.data;
    if (!location) {
      return {
        rotation: 0,
        belowHorizon: false,
        extinction: "rgba(0, 0, 0, 0)",
      };
    }

    const { parallacticDeg, altitudeDeg } = getMoonSkyAngles(now, location.lat, location.lon);
    const sunElevDeg = computeSolarElevationDeg(location.lat, location.lon, now);
    return {
      rotation: parallacticDeg,
      // Stryker disable next-line EqualityOperator: differs only at an altitude of exactly 0
      belowHorizon: altitudeDeg <= 0,
      extinction: moonExtinctionTint(altitudeDeg, sunElevDeg),
    };
  }
}
