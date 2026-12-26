import { getMoonSkyAngles } from "../astronomy/parallactic.js";
import { computeSolarElevationDeg, SUNSET_ELEVATION_DEG } from "../astronomy/solar-position.js";
import type { HASSConfig, Hemisphere, LocationData } from "../types.js";

const CIVIL_DUSK_DEG = -6;

// Extra optical depth per airmass compared with red light.
const GREEN_EXTINCTION_PER_AIRMASS = 0.037;
const BLUE_EXTINCTION_PER_AIRMASS = 0.133;

// A visual choice, not physics: show less colour rather than more.
const EXTINCTION_TINT_STRENGTH = 0.5;

// airmass(): Kasten & Young 1989 — how many atmospheres-worth of air a sightline crosses,
// stated to stay accurate all the way to the horizon (unlike the naive secant `1/sin(altitude)`,
// which diverges to infinity there instead of the true, refraction-limited ~38).
function airmass(altitudeDeg: number): number {
  const altDeg = Math.max(altitudeDeg, 0);
  const altRad = (altDeg * Math.PI) / 180;
  return 1 / (Math.sin(altRad) + 0.50572 * (altDeg + 6.07995) ** -1.6364);
}

// The linear segment of the sRGB curve (f <= 0.0031308) is omitted: the smallest f reached here
// is about 0.086 (blue at the horizon).
function encodeSrgb(f: number): number {
  return 1.055 * f ** (1 / 2.4) - 0.055;
}

/**
 * The colour of the Moon's extinction layer, as an rgba() string.
 *
 * The reddening depends only on the Moon's altitude, not on the Sun; a zenith Moon is neutral.
 * With the Sun up the layer is fully transparent, because the added sky light that would dilute
 * the tint is not painted on the disc. By civil dusk that light is negligible against the disc
 * for a Moon at about 5 degrees altitude and up; lower it is not, and full strength at the
 * horizon is a simplification.
 */
export function moonExtinctionTint(altitudeDeg: number, sunElevDeg: number): string {
  const extraAirmass = Math.max(0, airmass(altitudeDeg) - 1);
  const channel = (depthPerAirmass: number): number =>
    Math.round(
      255 * encodeSrgb(Math.exp(-depthPerAirmass * extraAirmass * EXTINCTION_TINT_STRENGTH))
    );
  const twilight = (SUNSET_ELEVATION_DEG - sunElevDeg) / (SUNSET_ELEVATION_DEG - CIVIL_DUSK_DEG);
  const alpha = Math.max(0, Math.min(1, twilight));
  const green = channel(GREEN_EXTINCTION_PER_AIRMASS);
  const blue = channel(BLUE_EXTINCTION_PER_AIRMASS);
  return `rgba(255, ${green}, ${blue}, ${alpha.toFixed(2)})`;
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
