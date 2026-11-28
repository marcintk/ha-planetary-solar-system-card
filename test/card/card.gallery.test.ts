import { afterEach, describe, expect, it, vi } from "vitest";
import { EPIC_BASE_URL } from "../../src/card/gallery/source-resolver-dscovr-earth.js";
import { requireDefined } from "../../src/require-defined.js";
import { clickButton, createAndMount, setupCardTest, type TestCard } from "./helpers.js";

setupCardTest();

// The image gallery: strip, panel, source resolution, retries, and its own auto-switch timer.
describe("SolarViewCard gallery", () => {
  describe("gallery", () => {
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    // gallery.mode: "both" by default in this suite — mode-specific behavior is covered
    // separately below, everything else here tests the gallery feature itself. Any mode
    // other than "none" auto-opens the strip on connect, so most tests here don't need to
    // click the gallery button to open it — only to close/reopen it.
    // Not the shared createAndMount: every test here needs the gallery switched on.
    function mountWithGallery(
      config: { gallery?: Record<string, unknown>; [key: string]: unknown } = {}
    ) {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      const { gallery, ...rest } = config;
      card.setConfig({
        gallery: { mode: "both", mymoon: true, moon: true, earth: true, sun: true, ...gallery },
        ...rest,
      });
      document.body.appendChild(card);
      return card;
    }

    function stubEarthFetch(identifier = "20260810234950") {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([{ identifier }]),
      });
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    // Moon costs no network and cannot fail, so the button is always offered — the default
    // "closed" mode keeps the strip itself out of the way until the user asks for it.
    it("gallery button shows by default with the strip collapsed (no config)", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      document.body.appendChild(card);
      expect(
        requireDefined(card.shadowRoot).querySelector('button[data-action="gallery"]')
      ).toBeTruthy();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeNull();
      card.remove();
    });

    it("disables the gallery button with a 'No images available' title while nothing is drawable and re-enables it after recovery", () => {
      const card = createAndMount({ gallery: { mode: "closed" } });
      const real = card._gallery.viewModel.bind(card._gallery);
      let nothingDrawable = true;
      vi.spyOn(card._gallery, "viewModel").mockImplementation((position) => ({
        ...real(position),
        nothingDrawable,
      }));
      const button = () =>
        requireDefined(card.shadowRoot).querySelector('button[data-action="gallery"]');

      card._render();
      expect((requireDefined(button()) as HTMLButtonElement).disabled).toBe(true);
      expect((requireDefined(button()) as HTMLElement).title).toBe("No images available");
      (requireDefined(button()) as HTMLElement).click();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeNull();

      nothingDrawable = false;
      card._render();
      expect((requireDefined(button()) as HTMLButtonElement).disabled).toBe(false);
      expect((requireDefined(button()) as HTMLElement).title).toBe("Show image gallery");
      card.remove();
    });

    it("disables the gallery button once the real controller sees its only source fail repeatedly", () => {
      stubEarthFetch();
      const card = mountWithGallery({
        gallery: { mode: "closed", mymoon: false, moon: false, earth: true, sun: false },
      });
      const button = () =>
        requireDefined(card.shadowRoot).querySelector('button[data-action="gallery"]');
      expect((requireDefined(button()) as HTMLButtonElement).disabled).toBe(false);
      expect((requireDefined(button()) as HTMLElement).title).toBe("Show image gallery");

      for (let i = 0; i < 5; i++) card._gallery._resolver.recordFailure("earth");
      card._render();

      expect(card._gallery.viewModel("below").nothingDrawable).toBe(true);
      expect((requireDefined(button()) as HTMLButtonElement).disabled).toBe(true);
      expect((requireDefined(button()) as HTMLElement).title).toBe("No images available");
      card.remove();
    });

    it("opening the default gallery shows only mymoon, the one tile enabled by default", async () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      document.body.appendChild(card);
      clickButton(card, "gallery");
      await flush();

      const tiles = [...requireDefined(card.shadowRoot).querySelectorAll(".gallery > *")];
      expect(tiles.map((t) => t.getAttribute("data-source"))).toEqual(["mymoon"]);
      card.remove();
    });

    // Order is fixed (mymoon, moon, earth, sun) now that individual booleans replace the old
    // ordered sources list — there is no longer a list position to render tiles by.
    it("renders enabled tiles in the fixed mymoon/moon/earth/sun order regardless of config order", () => {
      const card = createAndMount({
        gallery: { mode: "open", sun: true, moon: true, mymoon: true },
      });
      const order = [...requireDefined(card.shadowRoot).querySelectorAll(".gallery > *")].map((t) =>
        t.getAttribute("data-source")
      );
      expect(order).toEqual(["mymoon", "moon", "sun"]);
      card.remove();
    });

    // Every NASA tile opens full-screen, including both moons — they are fetched images, so
    // the pointer affordance promises something a click can actually deliver.
    it("makes every strip tile a button", () => {
      const card = createAndMount({
        gallery: { mode: "open", mymoon: true, moon: true, earth: true, sun: true },
      });
      const tiles = [...requireDefined(card.shadowRoot).querySelectorAll(".gallery > *")];
      expect(tiles.map((t) => t.tagName)).toEqual(["BUTTON", "BUTTON", "BUTTON", "BUTTON"]);
      card.remove();
    });

    // The sky tile is the only one that can leave its image out entirely: below the horizon
    // there's nothing to show, rather than a Moon that isn't actually in view — but the tile
    // stays a button (still clickable, see "carries the sky rotation into the full-screen
    // view"), and its caption still reads the frame's own age like every other tile, never a
    // "below horizon" placeholder. Denton, 22 Aug 2026 05:00 CDT: the Moon is well below the
    // horizon.
    it("renders no image, but a normal age caption, when the Moon is below the horizon", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T10:15:00Z"));
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      document.body.appendChild(card);
      await vi.advanceTimersByTimeAsync(0);
      expect(
        requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"] img')
      ).toBeNull();
      expect(
        requireDefined(
          requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"] .gallery-age')
        ).textContent
      ).toBe("15m ago");
      card.remove();
      vi.useRealTimers();
    });

    // Below the horizon there is no Moon to show, but an empty black square reads as a tile
    // that failed to load. The text says which of the two it is.
    describe("no moon in the sky", () => {
      const DOWN = "2026-08-22T10:15:00Z"; // Denton, Moon well below the horizon
      const UP = "2026-08-22T02:15:00Z"; // same place, Moon up

      function mountAt(iso: string | number | Date) {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(iso));
        const card = document.createElement("ha-planetary-solar-system-card-test");
        card.setConfig({
          gallery: { mode: "open" },
          location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
        });
        document.body.appendChild(card);
        return card;
      }

      it("names the empty sky in the tile instead of leaving it blank", async () => {
        const card = mountAt(DOWN);
        await vi.advanceTimersByTimeAsync(0);
        const tile = requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"]');
        expect(requireDefined(tile).querySelector("img")).toBeNull();
        expect(
          requireDefined(requireDefined(tile).querySelector(".no-sky")).textContent.trim()
        ).toBe("No MoonSky");
        card.remove();
        vi.useRealTimers();
      });

      // The caption is the tile's own line and stays put — the message replaces the image, not
      // the label or the frame age every other tile also carries.
      it("keeps the normal caption underneath it", async () => {
        const card = mountAt(DOWN);
        await vi.advanceTimersByTimeAsync(0);
        const tile = requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"]');
        expect(
          requireDefined(requireDefined(tile).querySelector(".gallery-label")).textContent
        ).toBe("MY MOON");
        expect(requireDefined(tile).getAttribute("title")).toBe(
          "Moon from your sky · NASA SVS render"
        );
        expect(requireDefined(requireDefined(tile).querySelector(".gallery-age")).textContent).toBe(
          "15m ago"
        );
        card.remove();
        vi.useRealTimers();
      });

      it("says the same thing full-screen, rather than the geocentric render", async () => {
        const card = mountAt(DOWN);
        await vi.advanceTimersByTimeAsync(0);
        requireDefined(
          requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="mymoon"]')
        ).click();
        await vi.advanceTimersByTimeAsync(0);

        expect(requireDefined(card.shadowRoot).querySelector("#image-view")).toBeNull();
        expect(
          requireDefined(
            requireDefined(card.shadowRoot).querySelector(".image-view-frame .no-sky")
          ).textContent.trim()
        ).toBe("No MoonSky");
        card.remove();
        vi.useRealTimers();
      });

      // The image it replaces was the way back out of the panel, so the message has to be too.
      it("closes the panel when the message is clicked", async () => {
        const card = mountAt(DOWN);
        await vi.advanceTimersByTimeAsync(0);
        requireDefined(
          requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="mymoon"]')
        ).click();
        await vi.advanceTimersByTimeAsync(0);
        expect(card._gallery.panelMode).toBe("mymoon");

        requireDefined(
          requireDefined(card.shadowRoot).querySelector<HTMLElement>(".image-view-frame .no-sky")
        ).click();
        await vi.advanceTimersByTimeAsync(0);
        expect(card._gallery.panelMode).toBe("none");
        card.remove();
        vi.useRealTimers();
      });

      it("shows the Moon, and no message, once it is up", async () => {
        const card = mountAt(UP);
        await vi.advanceTimersByTimeAsync(0);
        const tile = requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"]');
        expect(requireDefined(tile).querySelector("img")).not.toBeNull();
        expect(requireDefined(tile).querySelector(".no-sky")).toBeNull();

        (requireDefined(tile) as HTMLElement).click();
        await vi.advanceTimersByTimeAsync(0);
        expect(requireDefined(card.shadowRoot).querySelector("#image-view")).not.toBeNull();
        expect(requireDefined(card.shadowRoot).querySelector(".no-sky")).toBeNull();
        card.remove();
        vi.useRealTimers();
      });

      // Every other source is a photograph of a body that is always there to photograph.
      it("never appears on a source that is not the observer's own sky", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(DOWN));
        const card = document.createElement("ha-planetary-solar-system-card-test");
        card.setConfig({
          gallery: { mode: "open", moon: true, earth: true, sun: true },
          location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
        });
        document.body.appendChild(card);
        await vi.advanceTimersByTimeAsync(0);
        for (const source of ["moon", "earth", "sun"]) {
          expect(
            requireDefined(card.shadowRoot).querySelector(`[data-source="${source}"] .no-sky`)
          ).toBeNull();
        }
        card.remove();
        vi.useRealTimers();
      });
    });

    // Same location, an instant the Moon is actually up for: the caption falls back to the
    // normal frame-age phrasing, same as every other tile — it needs the resolved image date,
    // so unlike the below-horizon case this waits for the background fetch to land.
    it("shows the normal age caption when the Moon is up", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T02:15:00Z"));
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      document.body.appendChild(card);
      await vi.advanceTimersByTimeAsync(0);
      expect(
        requireDefined(
          requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"] .gallery-age')
        ).textContent
      ).toBe("15m ago");
      card.remove();
      vi.useRealTimers();
    });

    // The sky tile's day/twilight/night color washes over the Moon photo itself (a
    // .gallery-thumb-tint layer), not the tile behind it — solid colors, not the visibility
    // cone's translucent tints, since a wash needs to actually show up against the photo.
    it("tints the sky tile's photo by the observer's own day/night, not the Moon's", () => {
      vi.useFakeTimers();
      const config = {
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      };
      const tintOf = (card: TestCard) =>
        requireDefined(card.shadowRoot)
          .querySelector('[data-source="mymoon"] .gallery-thumb-tint')
          ?.getAttribute("style");

      vi.setSystemTime(new Date("2026-08-22T22:00:00Z")); // 17:00 CDT: Sun up, Moon just risen
      const dayCard = document.createElement("ha-planetary-solar-system-card-test");
      dayCard.setConfig(config);
      document.body.appendChild(dayCard);
      expect(tintOf(dayCard)).toContain("background: #d0d0d0");
      dayCard.remove();

      vi.setSystemTime(new Date("2026-08-22T03:00:00Z")); // 22:00 CDT: deep night, Moon still up
      const nightCard = document.createElement("ha-planetary-solar-system-card-test");
      nightCard.setConfig(config);
      document.body.appendChild(nightCard);
      expect(tintOf(nightCard)).toContain("background: #06050a");
      nightCard.remove();
      vi.useRealTimers();
    });

    // gallery.mymoon_tint defaults to false (beta flag) — the altitude-extinction layer stays
    // off unless a user opts in, so the sky-elevation wash is the only tint layer by default.
    it("omits the altitude extinction tint layer by default", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T03:00:00Z")); // 22:00 CDT: Moon up at this site
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      document.body.appendChild(card);
      const tints = requireDefined(card.shadowRoot).querySelectorAll(
        '[data-source="mymoon"] .gallery-thumb-tint'
      );
      expect(tints.length).toBe(1);
      card.remove();
      vi.useRealTimers();
    });

    // #178: a second, independent tint layer stacked on the sky-elevation one — the Moon's own
    // altitude (extinction), not just what the sky looks like. High altitude, low horizon
    // strength: rgba alpha should be near 0 rather than the near-full-strength it'd be low down.
    it("stacks a second tint layer for the Moon's own altitude extinction when gallery.mymoon_tint is enabled", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T03:00:00Z")); // 22:00 CDT: Moon up at this site
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({
        gallery: { mode: "open", mymoon_tint: true },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      document.body.appendChild(card);
      const tints = requireDefined(card.shadowRoot).querySelectorAll(
        '[data-source="mymoon"] .gallery-thumb-tint'
      );
      expect(tints.length).toBe(2);
      expect(requireDefined(tints[1]).getAttribute("style")).toMatch(
        /background: rgba\(255, 102, 26, 0\.\d\d\)/
      );
      card.remove();
      vi.useRealTimers();
    });

    // No location means no observer to light the tint for, same reasoning as the unrotated
    // frame: the honest default, not a guess.
    it("falls back to a black tint with no location known", () => {
      const card = createAndMount({ gallery: { mode: "open" } });
      const style = requireDefined(
        requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"] .gallery-thumb-tint')
      ).getAttribute("style");
      expect(style).toContain("background: #000");
      card.remove();
    });

    // The tile itself stays plain black like every other tile — the color lives on the Moon's
    // own photo (the tint layer), not the button behind it.
    it("keeps the tile's own background plain, unlike the tint on its photo", () => {
      const card = createAndMount({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      expect(
        requireDefined(
          requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"]')
        ).getAttribute("style")
      ).toBe(null);
      card.remove();
    });

    // The frame itself (not the tint overlay) stays plain black, same as every other panel —
    // the wash below paints as its own layer over the photo, not the frame's own background.
    it("keeps the full-screen panel's own background plain black, even for the sky tile", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T18:00:00Z")); // Sun well up (irrelevant to the panel)
      const card = createAndMount({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      await vi.advanceTimersByTimeAsync(0);
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="mymoon"]')
      ).click();
      await vi.advanceTimersByTimeAsync(0);
      expect(
        requireDefined(
          requireDefined(card.shadowRoot).querySelector(".image-view-frame")
        ).getAttribute("style")
      ).toBe(null);
      card.remove();
      vi.useRealTimers();
    });

    // The full-screen panel now matches the thumbnail: the day/twilight/night wash is always on
    // for the sky tile, independent of gallery.mymoon_tint (that flag only gates the second,
    // altitude-extinction layer below).
    it("tints the full-screen panel by the observer's own day/night, same as the thumbnail", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T22:00:00Z")); // 17:00 CDT: Sun up, Moon just risen
      const card = createAndMount({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      await vi.advanceTimersByTimeAsync(0);
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="mymoon"]')
      ).click();
      await vi.advanceTimersByTimeAsync(0);
      const tints = requireDefined(card.shadowRoot).querySelectorAll(".image-view-tint");
      expect(tints.length).toBe(1);
      expect(requireDefined(tints[0]).getAttribute("style")).toContain("background: #d0d0d0");
      card.remove();
      vi.useRealTimers();
    });

    // #178: a second, independent tint layer stacked on the sky-elevation one, gated behind
    // gallery.mymoon_tint — same two-layer shape as the thumbnail's .gallery-thumb-tint pair.
    it("stacks the altitude extinction tint on top of the wash when gallery.mymoon_tint is enabled", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T03:00:00Z")); // 22:00 CDT: Moon up at this site
      const card = createAndMount({
        gallery: { mode: "open", mymoon_tint: true },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      await vi.advanceTimersByTimeAsync(0);
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="mymoon"]')
      ).click();
      await vi.advanceTimersByTimeAsync(0);
      const tints = requireDefined(card.shadowRoot).querySelectorAll(".image-view-tint");
      expect(tints.length).toBe(2);
      expect(requireDefined(tints[1]).getAttribute("style")).toMatch(
        /background: rgba\(255, 102, 26, 0\.\d\d\)/
      );
      card.remove();
      vi.useRealTimers();
    });

    // Every fetched tile is cropped to the body itself, so the frame's black surround drops
    // out and the card shows through. Only the sky tile also rotates — that rotation is what
    // makes it the observer's view rather than NASA's, so the two moons must not match.
    it("crops every fetched tile to the disc, and rotates only the sky one", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T01:00:00Z"));
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({
        gallery: {
          mode: "open",
          shape: "circle",
          mymoon: true,
          moon: true,
          earth: true,
          sun: true,
        },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      document.body.appendChild(card);
      card._render();
      const styleOf = (source: string) =>
        requireDefined(
          requireDefined(card.shadowRoot).querySelector(`[data-source="${source}"] img`)
        ).getAttribute("style");
      for (const source of ["mymoon", "moon", "earth", "sun"]) {
        expect(styleOf(source)).toMatch(/^clip-path: circle\(\d+(\.\d+)?%\); transform: /);
      }
      expect(styleOf("mymoon")).toMatch(/rotate\(-?\d+(\.\d+)?deg\) scale\(/);
      expect(styleOf("moon")).toMatch(/transform: scale\(/);
      expect(styleOf("moon")).not.toContain("rotate");
      card.remove();
      vi.useRealTimers();
    });

    // Thumbnails are 216 px; the full-screen view is the same frame at 730. Swapping the size
    // segment keeps the panel on the exact frame the tile showed.
    it("opens the moon full-screen at the larger resolution", async () => {
      const card = createAndMount({ gallery: { mode: "open", moon: true } });
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="moon"]')
      ).click();
      await flush();
      const src = requireDefined(
        requireDefined(card.shadowRoot).querySelector("#image-view")
      ).getAttribute("src");
      expect(src).toContain("730x730_1x1_30p");
      expect(src).not.toContain("216x216");
      card.remove();
    });

    // "below" makes the strip a normal-flow sibling of the view, growing the card by its own
    // height — unlike "overlay", which floats over the view and legitimately must yield when
    // a panel opens. Regression: opening a panel used to hide the strip regardless of position,
    // which shrank the whole card back down the moment a below-position thumbnail was clicked.
    it("keeps the strip visible below the view after opening a panel", async () => {
      const card = createAndMount({ gallery: { mode: "open", position: "below", moon: true } });
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="moon"]')
      ).click();
      await flush();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery-below")).not.toBeNull();
      card.remove();
    });

    // In "below" position the just-clicked tile stays visible next to its own full-screen
    // view, so clicking it again is reachable — and reads as "close", not "reopen".
    it("closes the panel when the open tile is clicked again in below position", async () => {
      const card = createAndMount({ gallery: { mode: "open", position: "below", moon: true } });
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="moon"]')
      ).click();
      await flush();
      expect(
        requireDefined(requireDefined(card.shadowRoot).querySelector(".image-view-frame")).className
      ).toContain("visible");
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="moon"]')
      ).click();
      await flush();
      expect(
        requireDefined(requireDefined(card.shadowRoot).querySelector(".image-view-frame")).className
      ).not.toContain("visible");
      card.remove();
    });

    // Opening the sky tile must not snap back to the geocentric frame.
    //
    // Pinned to an instant the Moon is actually up: the panel only holds an image while it is,
    // so on real wall-clock time this asserted against whichever sky the suite happened to run
    // under, and would have started failing roughly half the day.
    it("carries the sky rotation into the full-screen view", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T02:15:00Z"));
      const card = createAndMount({
        gallery: { mode: "open" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      await vi.advanceTimersByTimeAsync(0);
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>('[data-source="mymoon"]')
      ).click();
      await vi.advanceTimersByTimeAsync(0);
      expect(
        requireDefined(requireDefined(card.shadowRoot).querySelector("#image-view")).getAttribute(
          "style"
        )
      ).toMatch(/transform: rotate\(-?\d+(\.\d+)?deg\)/);
      card.remove();
      vi.useRealTimers();
    });

    it("marks thumbnails with the circle class only when gallery.shape is circle", () => {
      const classesFor = (shape: string) => {
        const card = createAndMount({
          gallery: { mode: "open", shape, moon: true, earth: true, sun: true },
        });
        const thumbs = [...requireDefined(card.shadowRoot).querySelectorAll(".gallery-thumb")];
        const flags = thumbs.map((t) => t.classList.contains("gallery-thumb-circle"));
        card.remove();
        return flags;
      };
      expect(classesFor("circle").every(Boolean)).toBe(true);
      expect(classesFor("square").some(Boolean)).toBe(false);
    });

    // gallery.shape flips the crop between a round puck and a square one — both are scaled
    // to the same shared target size.
    it("crops to a square puck when gallery.shape is square", () => {
      const card = createAndMount({
        gallery: { mode: "open", shape: "square", moon: true, earth: true, sun: true },
      });
      const styleOf = (source: string) =>
        requireDefined(
          requireDefined(card.shadowRoot).querySelector(`[data-source="${source}"] img`)
        ).getAttribute("style");
      for (const source of ["moon", "earth", "sun"]) {
        expect(styleOf(source)).toMatch(/^clip-path: inset\(/);
      }
      card.remove();
    });

    // The sky tile follows gallery.shape exactly like every other tile now: same inset/circle
    // clip, same scale to the shared target size, rotation just applies on top of it. Any
    // corners the rotation swings outside the tile are cut by the tile's own overflow:hidden,
    // mymoon ignores gallery.shape and always circle-crops, even in square mode: a rotated
    // inset() square would still show the source JPEG's own black square canvas at every angle
    // but 0/90/180/270, and a circle is the one shape rotation can't do that to.
    it("keeps circle-cropping the sky tile even when gallery.shape is square", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-08-22T02:15:00Z")); // Moon up, see "shows the normal age..."
      const card = createAndMount({
        gallery: { mode: "open", shape: "square" },
        location: { latitude: 33.2148, longitude: -97.1331, timezone: "America/Chicago" },
      });
      const style = requireDefined(
        requireDefined(card.shadowRoot).querySelector('[data-source="mymoon"] img')
      ).getAttribute("style");
      expect(style).toMatch(/^clip-path: circle\(/);
      expect(style).toMatch(/rotate\(-?\d+(\.\d+)?deg\) scale\(/);
      card.remove();
      vi.useRealTimers();
    });

    it("labels the two moon tiles apart", () => {
      const card = createAndMount({ gallery: { mode: "open", moon: true } });
      const labelOf = (source: string) =>
        requireDefined(
          requireDefined(card.shadowRoot).querySelector(`[data-source="${source}"] .gallery-label`)
        ).textContent;
      expect(labelOf("moon")).toBe("MOON");
      expect(labelOf("mymoon")).toBe("MY MOON");
      card.remove();
    });

    // The caption is what makes the tiles read as one strip. Comparing the shapes rather
    // than eyeballing each one means a future divergence fails here instead of shipping.
    // Order is load-bearing now: the caption is a centred column, so the label span is the
    // line above the body and the age span the line below it.
    it("gives every tile the same caption structure", () => {
      const card = createAndMount({
        gallery: { mode: "open", mymoon: true, moon: true, earth: true, sun: true },
      });
      const shapes = [...requireDefined(card.shadowRoot).querySelectorAll(".gallery-info")].map(
        (info) => [...info.children].map((el) => `${el.tagName}.${el.className}`)
      );
      expect(shapes).toHaveLength(4);
      expect(new Set(shapes.map((s) => s.join(","))).size).toBe(1);
      expect(shapes[0]).toEqual(["SPAN.gallery-label", "SPAN.gallery-age"]);
      card.remove();
    });

    it("gallery button shows and strip is open by default when gallery.mode: both", () => {
      const card = mountWithGallery();
      expect(
        requireDefined(card.shadowRoot).querySelector('button[data-action="gallery"]')
      ).toBeTruthy();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeTruthy();
      card.remove();
    });

    it("shows all four thumbnails as soon as the card connects", async () => {
      stubEarthFetch();
      const card = mountWithGallery();
      await flush();
      const thumbs = [...requireDefined(card.shadowRoot).querySelectorAll(".gallery-thumb")];
      expect(thumbs.map((t) => (t as HTMLElement).dataset.source)).toEqual([
        "mymoon",
        "moon",
        "earth",
        "sun",
      ]);
      const labels = thumbs.map(
        (t) => requireDefined(t.querySelector(".gallery-label")).textContent
      );
      expect(labels).toEqual(["MY MOON", "MOON", "EARTH", "SUN"]);

      // Each candidate is preloaded off-DOM before it's ever assigned to the thumbnail, so
      // by the time the fetch/preload chain settles the age is already known — no separate
      // on-<img> "load" event needed. The sky tile is the one that can point forwards, at
      // 22:00 local, or say the Moon is not up at all.
      for (const thumb of thumbs) {
        const age = requireDefined(thumb.querySelector(".gallery-age")).textContent;
        expect(age).toMatch(/^(in \d+[mh]|\d+[mh] ago|just now|below horizon)$/);
      }
      card.remove();
    });
    it("clicking the gallery button closes the strip; clicking again reopens it", async () => {
      const card = mountWithGallery();
      await flush();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeTruthy();
      clickButton(card, "gallery");
      await flush();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeNull();
      clickButton(card, "gallery");
      await flush();
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeTruthy();
      card.remove();
    });

    it("clicking a thumbnail shows the full image and hides the strip and solar view", async () => {
      const card = mountWithGallery();
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>(
          '.gallery-thumb[data-source="sun"]'
        )
      ).click();
      await flush();
      expect(card._gallery.panelMode).toBe("sun");
      expect(
        requireDefined(requireDefined(card.shadowRoot).querySelector(".status-bar")).textContent
      ).toContain("SUN · NASA SDO HMI");
      const img = requireDefined(card.shadowRoot).querySelector("#image-view");
      expect(requireDefined(requireDefined(img).parentElement).classList.contains("visible")).toBe(
        true
      );
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeNull();
      expect(
        requireDefined(
          requireDefined(card.shadowRoot).querySelector("#solar-view")
        ).classList.contains("hidden")
      ).toBe(true);
      card.remove();
    });
    it("full-screen status bar shows 'loading…' if opened before the background fetch has landed", () => {
      const card = mountWithGallery();
      // Click immediately — the mount's own background fetch is still in flight.
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>(
          '.gallery-thumb[data-source="sun"]'
        )
      ).click();
      expect(
        requireDefined(requireDefined(card.shadowRoot).querySelector(".status-bar")).textContent
      ).toContain("loading…");
      card.remove();
    });
    it("clicking the full image restores the solar view and the strip reappears", async () => {
      const card = mountWithGallery();
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>(
          '.gallery-thumb[data-source="sun"]'
        )
      ).click();
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>("#image-view")
      ).click();
      await flush();
      expect(card._gallery.panelMode).toBe("none");
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeTruthy();
      card.remove();
    });

    it("clicking the gallery button while a full image is shown closes both", async () => {
      const card = mountWithGallery();
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>(
          '.gallery-thumb[data-source="sun"]'
        )
      ).click();
      await flush();
      clickButton(card, "gallery");
      await flush();
      expect(card._gallery.panelMode).toBe("none");
      expect(requireDefined(card.shadowRoot).querySelector(".gallery")).toBeNull();
      card.remove();
    });

    // The <img> load/error handlers are the card's own wiring: what each one *does* is
    // GalleryController's, and tested there. These only prove the template's @load/@error
    // bindings reach the right method — the piece no controller test can see.
    describe("image event wiring", () => {
      it("routes the panel image's error event to the controller", async () => {
        const card = mountWithGallery();
        await flush();
        requireDefined(
          requireDefined(card.shadowRoot).querySelector<HTMLElement>(
            '.gallery-thumb[data-source="sun"]'
          )
        ).click();
        await flush();
        expect(card._gallery.panelMode).toBe("sun");

        requireDefined(requireDefined(card.shadowRoot).querySelector("#image-view")).dispatchEvent(
          new Event("error")
        );
        await flush();
        expect(card._gallery.panelMode).toBe("none");
        expect(card._gallery.error).toContain("unavailable");
        card.remove();
      });

      it("routes the panel image's load event to the controller", async () => {
        const card = mountWithGallery();
        await flush();
        requireDefined(
          requireDefined(card.shadowRoot).querySelector<HTMLElement>(
            '.gallery-thumb[data-source="sun"]'
          )
        ).click();
        await flush();
        card._gallery._panel.loaded = false;
        expect(card._gallery.imageLoaded).toBe(false);

        requireDefined(requireDefined(card.shadowRoot).querySelector("#image-view")).dispatchEvent(
          new Event("load")
        );
        await flush();
        expect(card._gallery.imageLoaded).toBe(true);
        card.remove();
      });

      it("routes a sun thumbnail's error event to the controller", async () => {
        const card = mountWithGallery();
        await flush();
        expect(card._gallery.images.sun).toBeDefined();

        requireDefined(
          requireDefined(card.shadowRoot).querySelector('.gallery-thumb[data-source="sun"] img')
        ).dispatchEvent(new Event("error"));
        await flush();
        expect(card._gallery.images.sun).toBeUndefined();
        card.remove();
      });
    });

    it("clicking the earth thumbnail fetches the latest EPIC image and shows it", async () => {
      stubEarthFetch();
      const card = mountWithGallery();
      await flush();
      requireDefined(
        requireDefined(card.shadowRoot).querySelector<HTMLElement>(
          '.gallery-thumb[data-source="earth"]'
        )
      ).click();
      await flush();
      const img = requireDefined(card.shadowRoot).querySelector("#image-view");
      expect(requireDefined(requireDefined(img).parentElement).classList.contains("visible")).toBe(
        true
      );
      expect((requireDefined(img) as HTMLImageElement).src).toBe(
        `${EPIC_BASE_URL}/archive/natural/2026/08/10/jpg/epic_1b_20260810234950.jpg`
      );
      expect(
        requireDefined(requireDefined(card.shadowRoot).querySelector(".status-bar")).textContent
      ).toContain("EARTH · NOAA DSCOVR EPIC");
      card.remove();
    });
    // The legacy source-picking modes still open the strip, they just no longer prune it —
    // an unmigrated dashboard gains the tiles it never asked for rather than breaking.
    it.each(["earth", "sun", "both"])(
      "legacy gallery.mode: %s opens the whole strip",
      async (mode) => {
        stubEarthFetch();
        const card = mountWithGallery({ gallery: { mode } });
        await flush();
        const thumbs = requireDefined(card.shadowRoot).querySelectorAll(".gallery-thumb");
        expect([...thumbs].map((t) => (t as HTMLElement).dataset.source)).toEqual([
          "mymoon",
          "moon",
          "earth",
          "sun",
        ]);
        card.remove();
      }
    );
    it("gallery.mode: slide shows one thumbnail at a time, flipping on its own interval", async () => {
      vi.useFakeTimers();
      stubEarthFetch();
      const card = mountWithGallery({ gallery: { mode: "slide", slide_interval_secs: 120 } });
      await vi.advanceTimersByTimeAsync(0);

      let thumbs = requireDefined(card.shadowRoot).querySelectorAll(".gallery-thumb");
      expect(thumbs.length).toBe(1);
      expect((requireDefined(thumbs[0]) as HTMLElement).dataset.source).toBe("mymoon");

      await vi.advanceTimersByTimeAsync(120 * 1000);
      thumbs = requireDefined(card.shadowRoot).querySelectorAll(".gallery-thumb");
      expect(thumbs.length).toBe(1);
      expect((requireDefined(thumbs[0]) as HTMLElement).dataset.source).toBe("moon");

      card.remove();
      vi.useRealTimers();
    });
  });
});
