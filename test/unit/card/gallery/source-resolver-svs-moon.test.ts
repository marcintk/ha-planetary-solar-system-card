import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDebugAccumulator } from "../../../../src/card/gallery/debug-stats.js";
import { NoProductError } from "../../../../src/card/gallery/source-resolver.js";
import {
  getMoonFrameImage,
  MOON_FRAME_MS,
  MOON_PRODUCT_IDS,
  moonFrameUrl,
  SvsMoonResolver,
} from "../../../../src/card/gallery/source-resolver-svs-moon.js";
import { UrlCache } from "../../../../src/card/gallery/url-cache.js";

function stubImageDecode(succeeds = true) {
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      decode() {
        return succeeds ? Promise.resolve() : Promise.reject(new Error("decode failed"));
      }
    }
  );
}

describe("source-resolver-svs-moon", () => {
  let cache: UrlCache;

  beforeEach(() => {
    cache = new UrlCache();
    // preloadImage() never clears its 15s timeout; a real one would outlive the test.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("moonFrameUrl", () => {
    // The frame number is the 1-based hour of the year, which is how SVS names the 8,760
    // pre-rendered frames of its annual "Moon Phase and Libration" product.
    const FRAMES: [string, string][] = [
      ["2026-08-21T12:00:00Z", "moon.5581.jpg"],
      ["2026-01-05T03:00:00Z", "moon.0100.jpg"],
      ["2026-12-30T18:00:00Z", "moon.8731.jpg"],
    ];

    it.each(FRAMES)("names the frame for %s", (utc, filename) => {
      expect(moonFrameUrl(new Date(utc))).toContain(filename);
    });

    it("uses the first hour of the year for its first instant", () => {
      expect(moonFrameUrl(new Date("2026-01-01T00:00:00Z"))).toContain("moon.0001.jpg");
    });

    // Product 5587 (2026) lives under a005500/a005587 — the group is the id floored to 100.
    it("builds the NASA science assets URL for a 2026 instant", () => {
      expect(moonFrameUrl(new Date("2026-12-24T09:00:00Z"))).toBe(
        "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005500/a005587/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.8578.jpg"
      );
    });

    it("builds the NASA science assets URL for the 2027 product 5691", () => {
      expect(moonFrameUrl(new Date("2027-03-04T07:00:00Z"))).toBe(
        "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005600/a005691/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.1496.jpg"
      );
    });

    it("maps the first and last hours of 2027 to frames 1 and 8760 of product 5691", () => {
      const first = moonFrameUrl(new Date("2027-01-01T00:00:00Z"));
      const last = moonFrameUrl(new Date("2027-12-31T23:00:00Z"));
      expect(first).toContain("a005691");
      expect(first).toContain("moon.0001.jpg");
      expect(last).toContain("a005691");
      expect(last).toContain("moon.8760.jpg");
    });

    // Every frame for a mapped year is pre-published, so a miss can only mean the year has no
    // product constant yet. Failing loudly is the point: a silent fallback to another year's
    // product would show a confidently wrong Moon.
    it("throws for a year with no published product", () => {
      expect(() => moonFrameUrl(new Date("2019-06-01T00:00:00Z"))).toThrow(/2019/);
    });

    it("throws a NoProductError for a year with no published product", () => {
      expect(() => moonFrameUrl(new Date("2019-06-01T00:00:00Z"))).toThrow(NoProductError);
    });

    it("maps every product id it knows to a distinct year", () => {
      const years = Object.keys(MOON_PRODUCT_IDS);
      const ids = Object.values(MOON_PRODUCT_IDS);
      expect(new Set(ids).size).toBe(ids.length);
      expect(years.length).toBeGreaterThanOrEqual(5);
    });
  });

  // The base URL and the product table are built when the module is evaluated, so re-evaluate it
  // inside the test to check what a fresh load really produces.
  describe("module constants", () => {
    it("builds the published asset URLs and product ids on a fresh load", async () => {
      vi.resetModules();
      const fresh = await import("../../../../src/card/gallery/source-resolver-svs-moon.js");

      expect(fresh.MOON_PRODUCT_IDS).toMatchObject({
        2022: 4955,
        2023: 5048,
        2024: 5187,
        2025: 5415,
        2026: 5587,
        2027: 5691,
      });
      expect(fresh.moonFrameUrl(new Date("2026-12-24T09:00:00Z"))).toBe(
        "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a005500/a005587/frames/730x730_1x1_30p.jpg/_jcr_content/items/moon.8578.jpg"
      );
    });
  });

  describe("getMoonFrameImage", () => {
    it("dates the image by the nearest hour, not the query instant", () => {
      const { date } = getMoonFrameImage(new Date("2026-08-21T12:42:30Z"));
      expect(date.toISOString()).toBe("2026-08-21T13:00:00.000Z");
    });

    it("rounds down when the instant is before the half hour", () => {
      const { date } = getMoonFrameImage(new Date("2026-08-21T12:17:30Z"));
      expect(date.toISOString()).toBe("2026-08-21T12:00:00.000Z");
    });
  });

  describe("SvsMoonResolver", () => {
    const NOW = Date.UTC(2026, 7, 21, 12, 42, 30);

    it("resolves the nearest hour's frame", async () => {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      stubImageDecode();
      const resolver = new SvsMoonResolver("moon", () => new Date(Date.now()), cache);
      const image = await resolver.resolve(emptyDebugAccumulator(), emptyDebugAccumulator());
      expect(image.url).toContain("moon.5582.jpg");
    });

    // Both tiles ask for the same instant now (image-resolver.ts wires them to the same
    // reference-time function), so they share one cache entry under "moon" regardless of which
    // one's own `source` is "mymoon" — whichever resolves first does the real fetch/decode, the
    // other's getCached() finds it immediately.
    it("shares one cache entry between the object and sky resolvers", async () => {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      stubImageDecode();
      const now = () => new Date(Date.now());
      const object = new SvsMoonResolver("moon", now, cache);
      const sky = new SvsMoonResolver("mymoon", now, cache);
      const objectImage = await object.resolve(emptyDebugAccumulator(), emptyDebugAccumulator());

      const skyDebug = emptyDebugAccumulator();
      const skyImage = await sky.resolve(skyDebug, skyDebug);

      expect(skyImage).toEqual(objectImage);
      expect(cache.getStale("moon")?.url).toContain("moon.5582.jpg");
      // sky's resolve() found the entry object already wrote and decoded — a cache hit, no
      // fresh network attempt of its own.
      expect(skyDebug.cacheHits).toBe(1);
      expect(skyDebug.fetches).toBe(0);
    });

    // Freshness is URL identity, so every card holding a frame drops it at the same instant —
    // the moment the reference time crosses into the next hour — without a TTL to anchor.
    it("serves from cache until the frame's own hour is over", async () => {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      stubImageDecode();
      const resolver = new SvsMoonResolver("moon", () => new Date(Date.now()), cache);
      const debug = emptyDebugAccumulator();
      await resolver.resolve(debug, emptyDebugAccumulator());
      const fetchesAfterFirst = debug.fetches;

      vi.spyOn(Date, "now").mockReturnValue(NOW + 10 * 60000); // same hour
      await resolver.resolve(debug, emptyDebugAccumulator());
      expect(debug.fetches).toBe(fetchesAfterFirst);
      expect(debug.cacheHits).toBeGreaterThan(0);
    });

    it("moves to the next frame once the hour rolls over", async () => {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      stubImageDecode();
      const resolver = new SvsMoonResolver("moon", () => new Date(Date.now()), cache);
      await resolver.resolve(emptyDebugAccumulator(), emptyDebugAccumulator());

      vi.spyOn(Date, "now").mockReturnValue(NOW + MOON_FRAME_MS);
      const next = await resolver.resolve(emptyDebugAccumulator(), emptyDebugAccumulator());
      expect(next.url).toContain("moon.5583.jpg");
    });

    // No recover() override: every frame is pre-published, so a failure is not publish lag and
    // stepping backwards cannot help. It falls into the shared cooldown like any other source.
    it("propagates a failed decode rather than hunting earlier frames", async () => {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      stubImageDecode(false);
      const resolver = new SvsMoonResolver("moon", () => new Date(Date.now()), cache);
      await expect(
        resolver.resolve(emptyDebugAccumulator(), emptyDebugAccumulator())
      ).rejects.toThrow();
    });

    it("is unavailable after one failed resolve for an unmapped year and recovers once a mapped year resolves", async () => {
      stubImageDecode();
      let reference = new Date(Date.UTC(2099, 0, 1, 12));
      const resolver = new SvsMoonResolver("moon", () => reference, cache);
      expect(resolver.isPermanentlyUnavailable()).toBe(false);

      await expect(
        resolver.resolve(emptyDebugAccumulator(), emptyDebugAccumulator())
      ).rejects.toThrow("No NASA SVS moon product is published for 2099");
      expect(resolver.isPermanentlyUnavailable()).toBe(true);

      reference = new Date(Date.UTC(2026, 7, 21, 12));
      await resolver.resolve(emptyDebugAccumulator(), emptyDebugAccumulator());
      expect(resolver.isPermanentlyUnavailable()).toBe(false);
    });

    it("hydrates from a still-fresh cache after a remount", async () => {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      stubImageDecode();
      const first = new SvsMoonResolver("moon", () => new Date(Date.now()), cache);
      await first.resolve(emptyDebugAccumulator(), emptyDebugAccumulator());

      const remounted = new SvsMoonResolver("moon", () => new Date(Date.now()), cache);
      expect(remounted.hydrate()?.url).toContain("moon.5582.jpg");
    });
  });
});
