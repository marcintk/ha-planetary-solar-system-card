import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SolarViewCard } from "../../../src/card/card.js";
import { formatDate, formatRelativeWhen } from "../../../src/card/relative-time.js";
import {
  clickButton,
  createAndMount,
  dragView,
  getSvgViewBox,
  setupCardTest,
} from "../../toolkit/card.js";

setupCardTest();

const NOW = new Date("2026-03-15T12:00:00Z");
const HOUR = 3600000;
const LONDON = { config: { latitude: 51.5, longitude: -0.1, time_zone: "Europe/London" } };
const ALL_SOURCES = { mymoon: true, moon: true, earth: true, sun: true };

const $ = (card, selector) => card.shadowRoot.querySelector(selector);
const $$ = (card, selector) => [...card.shadowRoot.querySelectorAll(selector)];
const tile = (card, source) => $(card, `.gallery-thumb[data-source="${source}"]`);
const dateText = (card) => $(card, ".date").textContent;
const zoomText = (card) => $(card, ".zoom-level").textContent;

function seedImage(card, source) {
  const image = { url: `https://example.test/${source}.jpg`, date: new Date(NOW - 2 * HOUR) };
  card._gallery._images[source] = image;
  card._render();
  return image;
}

/** A card in London at an instant where the Moon is below (or above) the horizon. */
function mountWithMoon(below, config) {
  const card = createAndMount(config);
  card.hass = LONDON;
  let at = NOW;
  while (card._location.skyFrame(at).belowHorizon !== below) {
    at = new Date(at.getTime() + HOUR);
  }
  vi.setSystemTime(at);
  card._render();
  return { card, frame: card._location.skyFrame(at) };
}

describe("SolarViewCard behaviour", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("before any config", () => {
    it("draws the same solar view as an empty config", () => {
      const bare = createAndMount();
      const configured = createAndMount({});
      expect($(bare, "#solar-view").innerHTML).toBe($(configured, "#solar-view").innerHTML);
    });

    it("has no inline size, debug overlay, version or gallery strip", () => {
      const card = createAndMount();
      expect($(card, "#solar-view").getAttribute("style")).toBeNull();
      expect($(card, ".image-view-frame").getAttribute("style") || "").toBe("");
      expect($(card, ".card-version")).toBeNull();
      expect($(card, ".debug-overlay")).toBeNull();
      expect($(card, ".gallery")).toBeNull();
    });

    it("opens an overlay strip with an untinted mymoon tile", () => {
      const card = createAndMount();
      clickButton(card, "gallery");
      expect($(card, ".gallery").className).toBe("gallery gallery-overlay");
      expect(tile(card, "mymoon").classList.contains("gallery-thumb-circle")).toBe(false);
      expect($$(card, ".gallery-thumb-tint")).toHaveLength(1);
    });

    it("starts on the automatic theme and square tiles", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      expect(card._theme).toBe("auto");
      expect(card._galleryShape).toBe("square");
    });

    it("moves the view while the pointer is still down", () => {
      const card = createAndMount();
      const svg = $(card, "#solar-view svg");
      svg.getBoundingClientRect = () => ({ width: 400, height: 400 });
      svg.setPointerCapture = () => {};
      const viewBox = getSvgViewBox(card);
      svg.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200 }));
      svg.dispatchEvent(new PointerEvent("pointermove", { clientX: 230, clientY: 240 }));
      expect(getSvgViewBox(card)).not.toBe(viewBox);
    });

    it("tells Lit controllers when it is attached and detached", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      const seen = [];
      card.addController({
        hostConnected: () => seen.push("connected"),
        hostDisconnected: () => seen.push("disconnected"),
      });
      document.body.appendChild(card);
      card.remove();
      expect(seen).toEqual(["connected", "disconnected"]);
    });

    it("resumes the debug refresh when reattached", () => {
      const card = createAndMount({ debug: true });
      const count = vi.getTimerCount();
      card.remove();
      document.body.appendChild(card);
      expect(vi.getTimerCount()).toBe(count);
    });

    it("refreshes once a minute", () => {
      const card = createAndMount();
      vi.advanceTimersByTime(59999);
      expect(card._dateNav.currentDate).toEqual(NOW);
      vi.advanceTimersByTime(1);
      expect(card._dateNav.currentDate).toEqual(new Date(NOW.getTime() + 60000));
      expect(dateText(card)).toBe(formatDate(card._dateNav.currentDate));
    });
  });

  describe("timers", () => {
    it("starts none when an unmounted card is configured", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ gallery: { mode: "slide" } });
      expect(vi.getTimerCount()).toBe(0);
    });

    it("restarts the refresh timer at the new cadence on reconfigure", () => {
      const card = createAndMount({});
      const count = vi.getTimerCount();
      card.setConfig({ refresh_mins: 2 });
      expect(vi.getTimerCount()).toBe(count);
      vi.advanceTimersByTime(60000);
      expect(card._dateNav.currentDate).toEqual(NOW);
      vi.advanceTimersByTime(60000);
      expect(card._dateNav.currentDate).toEqual(new Date(NOW.getTime() + 120000));
    });

    it("cycles the zoom on a tick, but not while replaying", () => {
      const card = createAndMount({ refresh_mins: 0.1, zoom_animate: false });
      const initial = zoomText(card);
      vi.advanceTimersByTime(6000);
      expect(zoomText(card)).not.toBe(initial);
      const cycled = zoomText(card);
      vi.advanceTimersByTime(3000);
      clickButton(card, "replay");
      vi.advanceTimersByTime(3000);
      expect(card._dateNav.isReplaying).toBe(true);
      expect(zoomText(card)).toBe(cycled);
    });

    it("refreshes the gallery on a tick", async () => {
      // One tick, three hours out (past any fetch backoff). The default one-minute cadence would
      // redraw the card and animate its zoom 180 times on the way there.
      const card = createAndMount({ refresh_mins: 180, gallery: { earth: true } });
      await vi.advanceTimersByTimeAsync(10);
      const before = fetch.mock.calls.length;
      await vi.advanceTimersByTimeAsync(3 * HOUR);
      expect(fetch.mock.calls.length).toBeGreaterThan(before);
      card.remove();
    });

    it("re-renders every second only in debug mode", () => {
      const plain = createAndMount({});
      plain._theme = "dark";
      vi.advanceTimersByTime(1000);
      expect($(plain, ".card").style.color).toBe("");

      const debug = createAndMount({ debug: true });
      debug._theme = "dark";
      vi.advanceTimersByTime(1000);
      expect($(debug, ".card").style.color).toBe("rgb(225, 225, 225)");
    });

    it("adds and removes the debug timer as config.debug changes", () => {
      const card = createAndMount({});
      const count = vi.getTimerCount();
      card.setConfig({ debug: true });
      card.setConfig({ debug: true });
      expect(vi.getTimerCount()).toBe(count + 1);
      card.setConfig({});
      expect(vi.getTimerCount()).toBe(count);
      expect(card._debugTimer).toBeNull();
    });

    it("clears every timer on disconnect and stays stopped", () => {
      const card = createAndMount({ debug: true, gallery: { mode: "slide" } });
      clickButton(card, "replay");
      card.remove();
      expect(vi.getTimerCount()).toBe(0);
      card.setConfig({});
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("visibility", () => {
    function becomeVisible(hidden) {
      vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
      vi.setSystemTime(new Date(NOW.getTime() + HOUR));
      document.dispatchEvent(new Event("visibilitychange"));
    }

    it("catches up when the page becomes visible", () => {
      const card = createAndMount();
      becomeVisible(false);
      expect(card._dateNav.currentDate).toEqual(new Date(NOW.getTime() + HOUR));
    });

    it("does nothing while the page is hidden", () => {
      const card = createAndMount();
      becomeVisible(true);
      expect(card._dateNav.currentDate).toEqual(NOW);
    });

    it("stops listening once disconnected", () => {
      const card = createAndMount();
      card.remove();
      becomeVisible(false);
      expect(card._dateNav.currentDate).toEqual(NOW);
    });
  });

  describe("hass changes", () => {
    it("does not re-render for an unchanged location", () => {
      const card = createAndMount();
      card.hass = LONDON;
      card._theme = "dark";
      card.hass = LONDON;
      expect($(card, ".card").style.color).toBe("");
    });
  });

  describe("navigation", () => {
    const at = (ms) => new Date(NOW.getTime() + ms);
    const monthsFromNow = (n) => {
      const d = new Date(NOW);
      d.setMonth(d.getMonth() + n);
      return d;
    };

    it.each([
      ["hour-back", at(-HOUR)],
      ["hour-forward", at(HOUR)],
      ["day-back", at(-24 * HOUR)],
      ["day-forward", at(24 * HOUR)],
      ["month-back", monthsFromNow(-1)],
      ["month-forward", monthsFromNow(1)],
    ])("%s moves the date and suspends the zoom cycle", async (action, expected) => {
      // A fresh copy of the module, so its top-level tables are built while this test runs —
      // otherwise mutation testing can't tell which of them the test depends on.
      vi.resetModules();
      const fresh = await import("../../../src/card/card.js");
      const tag = `fresh-card-${action}`;
      customElements.define(tag, fresh.SolarViewCard);
      const card = document.createElement(tag);
      card.setConfig({ zoom_animate: false });
      document.body.appendChild(card);
      clickButton(card, action);
      expect(dateText(card)).toBe(formatDate(expected));
      expect($(card, '[data-action="today"]').className).toBe("active");
      const level = zoomText(card);
      vi.advanceTimersByTime(60000);
      expect(zoomText(card)).toBe(level);
    });

    it.each(["replay", "gallery"])("%s leaves the zoom cycle running", (action) => {
      const card = createAndMount({ zoom_animate: false });
      const level = zoomText(card);
      clickButton(card, action);
      vi.advanceTimersByTime(60000);
      expect(zoomText(card)).not.toBe(level);
    });

    it("Now leaves the zoom cycle running", () => {
      const card = createAndMount({ zoom_animate: false });
      const level = zoomText(card);
      clickButton(card, "today");
      vi.advanceTimersByTime(60000);
      expect(zoomText(card)).not.toBe(level);
    });

    it("zoom buttons step one level and highlight Now", () => {
      const card = createAndMount({
        default_zoom: 2,
        periodic_zoom_change: false,
        zoom_animate: false,
      });
      const today = $(card, '[data-action="today"]');
      expect(today.className).toBe("");
      const level = Number(zoomText(card));
      clickButton(card, "zoom-in");
      expect(Number(zoomText(card))).toBe(level + 1);
      expect(today.className).toBe("active");
      clickButton(card, "zoom-out");
      clickButton(card, "zoom-out");
      expect(Number(zoomText(card))).toBe(level - 1);
    });

    it("Now restores the date, zoom and pan", () => {
      const card = createAndMount({ zoom_animate: false });
      const level = zoomText(card);
      const viewBox = getSvgViewBox(card);
      clickButton(card, "zoom-in");
      dragView(card, 30, 40);
      clickButton(card, "day-back");
      clickButton(card, "today");
      expect(dateText(card)).toBe(formatDate(NOW));
      expect(zoomText(card)).toBe(level);
      expect(getSvgViewBox(card)).toBe(viewBox);
      expect($(card, '[data-action="today"]').className).toBe("");
    });

    it("dragging moves the view and then highlights Now", () => {
      const card = createAndMount({});
      const viewBox = getSvgViewBox(card);
      const svg = $(card, "#solar-view svg");
      svg.getBoundingClientRect = () => ({ width: 400, height: 400 });
      dragView(card, 30, 40);
      expect(getSvgViewBox(card)).not.toBe(viewBox);
      expect($(card, '[data-action="today"]').className).toBe("active");
    });

    it("replay disables date navigation but not itself, and names its span", () => {
      const card = createAndMount({});
      const buttons = [
        "month-back",
        "day-back",
        "hour-back",
        "today",
        "hour-forward",
        "day-forward",
        "month-forward",
      ].map((action) => $(card, `[data-action="${action}"]`));
      const replay = $(card, '[data-action="replay"]');
      expect(replay.title).toBe("Replay last 12h");
      expect(buttons.map((b) => b.disabled)).toEqual(Array(7).fill(false));
      replay.click();
      expect(buttons.map((b) => b.disabled)).toEqual(Array(7).fill(true));
      expect(replay.disabled).toBe(false);
      replay.click();
      expect(buttons.map((b) => b.disabled)).toEqual(Array(7).fill(false));
    });
  });

  describe("chrome", () => {
    it("shows the version and debug overlay only when asked", () => {
      const card = createAndMount({ show_version: true, debug: true });
      expect($(card, ".card-version").textContent).toBe(`v${__CARD_VERSION__}`);
      expect($(card, ".debug-overlay")).not.toBeNull();
    });

    it("labels the gallery button by whether anything can be drawn", () => {
      const card = createAndMount({});
      const button = $(card, '[data-action="gallery"]');
      expect(button.disabled).toBe(false);
      expect(button.title).toBe("Show image gallery");
      card.setConfig({ gallery: { mymoon: false } });
      card._render();
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("No images available");
    });

    it("drops the forced theme's host styles on returning to auto", () => {
      const card = createAndMount({ theme: "dark" });
      expect(card.style.background).toBe("rgb(28, 28, 28)");
      expect(card.style.color).toBe("rgb(225, 225, 225)");
      card.setConfig({});
      card._render();
      expect(card.style.background).toBe("");
      expect(card.style.color).toBe("");
      expect(card.style.getPropertyValue("--divider-color")).toBe("");
    });
  });

  describe("gallery tiles", () => {
    const config = { gallery: { ...ALL_SOURCES, position: "below", shape: "circle" } };

    it("renders each tile with its tooltip, shape, image and age", () => {
      const card = createAndMount(config);
      const image = seedImage(card, "moon");
      expect($(card, ".gallery").className).toBe("gallery gallery-below");
      const moon = tile(card, "moon");
      expect(moon.title).toBe("Moon from Earth's centre · NASA SVS render");
      expect(moon.className.trim()).toBe("gallery-thumb gallery-thumb-circle");
      expect(moon.querySelector("img").getAttribute("src")).toBe(image.url);
      expect(moon.querySelector(".gallery-label").textContent).toBe("MOON");
      expect(moon.querySelector(".gallery-age").textContent).toBe(
        formatRelativeWhen(image.date, NOW)
      );
      expect(moon.querySelector(".gallery-thumb-tint")).toBeNull();
      const earth = tile(card, "earth");
      expect(earth.querySelector("img").hasAttribute("src")).toBe(false);
      expect(earth.querySelector(".gallery-age").textContent).toBe("loading…");
    });

    it("uses a plain square tile class by default", () => {
      const card = createAndMount({ gallery: { moon: true } });
      expect(tile(card, "moon").className.trim()).toBe("gallery-thumb");
      expect(tile(card, "moon").querySelector("img").style.clipPath).toContain("inset(");
    });

    it("rotates and tints only the sky tile", () => {
      const { card, frame } = mountWithMoon(false, config);
      const sky = tile(card, "mymoon");
      const rotate = `rotate(${frame.rotation.toFixed(1)}deg)`;
      expect(sky.querySelector("img").style.transform).toContain(rotate);
      expect(tile(card, "moon").querySelector("img").style.transform).not.toContain("rotate");
      const tints = sky.querySelectorAll(".gallery-thumb-tint");
      expect(tints).toHaveLength(1);
      const style = tints[0].getAttribute("style");
      expect(style).toBe(
        `${sky.querySelector("img").getAttribute("style")}; background: ${frame.background}`
      );
    });

    it("adds the extinction tint with mymoon_tint", () => {
      const { card, frame } = mountWithMoon(false, { gallery: { mymoon_tint: true } });
      const sky = tile(card, "mymoon");
      const tints = sky.querySelectorAll(".gallery-thumb-tint");
      expect(tints).toHaveLength(2);
      expect(tints[1].getAttribute("style")).toBe(
        `${sky.querySelector("img").getAttribute("style")}; background: ${frame.extinction}`
      );
    });

    it("says there is no Moon below the horizon", () => {
      const { card } = mountWithMoon(true, config);
      const sky = tile(card, "mymoon");
      expect(sky.querySelector(".no-sky").textContent).toBe("No MoonSky");
      expect(sky.querySelector("img")).toBeNull();
      expect(tile(card, "moon").querySelector("img")).not.toBeNull();
    });

    it("drops the sun image only when the sun thumbnail fails", () => {
      const card = createAndMount(config);
      const sun = seedImage(card, "sun");
      seedImage(card, "moon");
      tile(card, "moon").querySelector("img").dispatchEvent(new Event("error"));
      expect(tile(card, "sun").querySelector("img").getAttribute("src")).toBe(sun.url);
      tile(card, "sun").querySelector("img").dispatchEvent(new Event("error"));
      expect(tile(card, "sun")).toBeNull();
      expect(tile(card, "moon")).not.toBeNull();
    });
  });

  describe("image panel", () => {
    const config = { height: 300, gallery: { ...ALL_SOURCES, position: "below" } };

    it("is hidden until a tile is opened", () => {
      const card = createAndMount(config);
      expect($(card, "#solar-view").className).toBe("");
      expect($(card, ".image-view-frame").className.trim()).toBe("image-view-frame");
    });

    it("shows the clicked source untouched and closes on image click", () => {
      const card = createAndMount(config);
      const image = seedImage(card, "earth");
      tile(card, "earth").click();
      expect($(card, "#solar-view").className).toBe("hidden");
      expect($(card, ".image-view-frame").classList.contains("visible")).toBe(true);
      expect($(card, ".image-view-frame").style.maxHeight).toBe("300px");
      expect($(card, "#image-view").getAttribute("src")).toBe(image.url);
      expect($(card, "#image-view").getAttribute("style") || "").toBe("");
      expect($(card, ".image-view-tint")).toBeNull();
      $(card, "#image-view").click();
      expect($(card, "#solar-view").className).toBe("");
    });

    it("has no src while loading, then reports load and failure", () => {
      const card = createAndMount(config);
      tile(card, "earth").click();
      const img = $(card, "#image-view");
      expect(img.hasAttribute("src")).toBe(false);
      expect($(card, ".status-bar").textContent).toContain("loading…");
      img.dispatchEvent(new Event("load"));
      expect($(card, ".status-bar").textContent).toContain("captured");
      img.dispatchEvent(new Event("error"));
      expect($(card, ".status-bar").textContent.trim()).toBe("DSCOVR Earth image unavailable");
      expect($(card, "#solar-view").className).toBe("");
    });

    it("rotates and tints the sky panel", () => {
      const { card, frame } = mountWithMoon(false, config);
      tile(card, "mymoon").click();
      expect($(card, "#image-view").getAttribute("style")).toBe(
        `transform: rotate(${frame.rotation.toFixed(1)}deg)`
      );
      const tints = $$(card, ".image-view-tint");
      expect(tints.map((t) => t.getAttribute("style"))).toEqual([
        `background: ${frame.background}`,
      ]);
    });

    it("adds the extinction tint to the sky panel with mymoon_tint", () => {
      const { card, frame } = mountWithMoon(false, {
        gallery: { mymoon_tint: true, position: "below" },
      });
      tile(card, "mymoon").click();
      expect($$(card, ".image-view-tint").map((t) => t.getAttribute("style"))).toEqual([
        `background: ${frame.background}`,
        `background: ${frame.extinction}`,
      ]);
    });

    it("replaces the image with a clickable message below the horizon", () => {
      const { card } = mountWithMoon(true, config);
      tile(card, "mymoon").click();
      expect($(card, "#image-view")).toBeNull();
      $(card, ".image-view-frame .no-sky").click();
      expect($(card, "#solar-view").className).toBe("");
    });
  });
});

// What's left once the view, navigation, gallery, status bar, and the two automatic behaviours
// have their own files: config parsing, appearance (height/theme), the hass setter and location
// resolution, and the lifecycle null guards.
describe("SolarViewCard", () => {
  it("should be a class", () => {
    expect(typeof SolarViewCard).toBe("function");
  });

  it("setConfig stores config", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ title: "test" });
    expect(card._config).toEqual({ title: "test" });
  });

  it("ecliptic_view defaults to false when not set", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({});
    expect(card._eclipticView).toBe(false);
  });

  it("ecliptic_view is true when config.ecliptic_view is 'south'", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ ecliptic_view: "south" });
    expect(card._eclipticView).toBe(true);
  });

  it("ecliptic_view is false when config.ecliptic_view is 'north'", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ ecliptic_view: "north" });
    expect(card._eclipticView).toBe(false);
  });

  it("ecliptic_view ignores unrecognised values", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ ecliptic_view: true });
    expect(card._eclipticView).toBe(false);
  });

  it("height defaults to no max-height (auto) when not set", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({});
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("");
    card.remove();
  });

  it("height: 'auto' produces no max-height", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ height: "auto" });
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("");
    card.remove();
  });

  it("height: 400 caps #solar-view and .image-view-frame at 400px", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ height: 400 });
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("400px");
    expect(card.shadowRoot.querySelector(".image-view-frame").style.maxHeight).toBe("400px");
    card.remove();
  });

  it("height: '300px' caps #solar-view and .image-view-frame at 300px", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ height: "300px" });
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("300px");
    expect(card.shadowRoot.querySelector(".image-view-frame").style.maxHeight).toBe("300px");
    card.remove();
  });

  it("height: '50%' reshapes the aspect-ratio instead of capping height", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ height: "50%" });
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.aspectRatio).toBe("2 / 1");
    expect(card.shadowRoot.querySelector(".image-view-frame").style.aspectRatio).toBe("2 / 1");
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("");
    card.remove();
  });

  it("height: '0%' ignores a zero percentage and falls back to auto", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ height: "0%" });
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.aspectRatio).toBe("");
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("");
    card.remove();
  });

  it("height ignores invalid values and falls back to auto", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ height: -10 });
    document.body.appendChild(card);
    expect(card.shadowRoot.querySelector("#solar-view").style.maxHeight).toBe("");
    card.remove();
  });

  it("theme defaults to auto (no forced background/color)", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({});
    document.body.appendChild(card);
    const cardEl = card.shadowRoot.querySelector(".card");
    expect(cardEl.style.background).toBe("");
    expect(cardEl.style.color).toBe("");
    card.remove();
  });

  it("theme: 'dark' forces a dark background/text pair regardless of the host theme", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ theme: "dark" });
    document.body.appendChild(card);
    const cardEl = card.shadowRoot.querySelector(".card");
    expect(cardEl.style.background).toBe("rgb(28, 28, 28)");
    expect(cardEl.style.color).toBe("rgb(225, 225, 225)");
    card.remove();
  });

  it("theme: 'light' forces a light background/text pair regardless of the host theme", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ theme: "light" });
    document.body.appendChild(card);
    const cardEl = card.shadowRoot.querySelector(".card");
    expect(cardEl.style.background).toBe("rgb(255, 255, 255)");
    expect(cardEl.style.color).toBe("rgb(33, 33, 33)");
    card.remove();
  });

  it("colors.background still overrides the forced theme's background", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ theme: "dark", colors: { background: "#ff00ff" } });
    document.body.appendChild(card);
    const cardEl = card.shadowRoot.querySelector(".card");
    expect(cardEl.style.background).toBe("rgb(255, 0, 255)");
    expect(cardEl.style.color).toBe("rgb(225, 225, 225)");
    card.remove();
  });

  it("theme: 'dark' resets HA theme custom properties (status-bar/nav backgrounds, borders) to 'initial' so they don't leak the host HA theme's colors", () => {
    // These vars are consumed by card-styles.ts (.status-bar/.nav background, borders) with a
    // currentColor fallback. "initial" is the guaranteed-invalid value for a custom property,
    // which is what makes var()'s fallback apply.
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ theme: "dark" });
    document.body.appendChild(card);
    expect(card.style.getPropertyValue("--secondary-background-color")).toBe("initial");
    expect(card.style.getPropertyValue("--divider-color")).toBe("initial");
    expect(card.style.getPropertyValue("--primary-text-color")).toBe("initial");
    card.remove();
  });

  it("theme: 'auto' leaves HA theme custom properties untouched", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({});
    document.body.appendChild(card);
    expect(card.style.getPropertyValue("--secondary-background-color")).toBe("");
    card.remove();
  });

  it("theme ignores unrecognised values and falls back to auto", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    card.setConfig({ theme: "purple" });
    document.body.appendChild(card);
    const cardEl = card.shadowRoot.querySelector(".card");
    expect(cardEl.style.background).toBe("");
    expect(cardEl.style.color).toBe("");
    card.remove();
  });

  it("getCardSize returns 6", () => {
    const card = document.createElement("ha-planetary-solar-system-card-test");
    expect(card.getCardSize()).toBe(6);
  });

  it("getStubConfig returns default config with all options", () => {
    expect(SolarViewCard.getStubConfig()).toEqual({
      default_zoom: 2,
      periodic_zoom_change: true,
      periodic_zoom_max: 4,
      refresh_mins: 1,
      zoom_animate: true,
      colors: {},
      gallery: { mode: "both" },
    });
  });

  describe("hass setter", () => {
    it("set hass updates location fields and re-renders", () => {
      const card = createAndMount();
      card.hass = {
        config: {
          latitude: 51.5,
          longitude: -0.1,
          time_zone: "Europe/London",
          location_name: "London",
        },
      };
      expect(card._location.data).toEqual({
        lat: 51.5,
        lon: -0.1,
        timezone: "Europe/London",
        zoneOverride: false,
      });
      expect(card._location.name).toBe("London");
      const bar = card.shadowRoot.querySelector(".status-bar");
      expect(bar).not.toBeNull();
      card.remove();
    });

    it("set hass does not re-render when location has not changed", () => {
      const card = createAndMount();
      const hassObj = {
        config: {
          latitude: 40,
          longitude: -74,
          time_zone: "America/New_York",
          location_name: "NY",
        },
      };
      card.hass = hassObj;
      const htmlAfterFirst = card.shadowRoot.innerHTML;
      card.hass = hassObj;
      // innerHTML should be identical — no re-render occurred
      expect(card.shadowRoot.innerHTML).toBe(htmlAfterFirst);
      card.remove();
    });

    it("set hass with null config fields clears location", () => {
      const card = createAndMount();
      card.hass = {
        config: {
          latitude: 51.5,
          longitude: -0.1,
          time_zone: "Europe/London",
          location_name: "London",
        },
      };
      expect(card._location.data?.lat).toBe(51.5);
      card.hass = { config: {} };
      expect(card._location.data).toBeNull();
      expect(card._location.name).toBeNull();
      card.remove();
    });
  });

  describe("location override", () => {
    it("config.location overrides HA lat/lon/hemisphere and status-bar name", () => {
      const card = createAndMount();
      card.hass = {
        config: {
          latitude: 51.5,
          longitude: -0.1,
          time_zone: "Europe/London",
          location_name: "London",
        },
      };
      card.setConfig({ location: { latitude: -34.9, longitude: -56.2, name: "Montevideo" } });
      card._render();
      expect(card._location.data?.lat).toBe(-34.9);
      expect(card._location.data?.lon).toBe(-56.2);
      expect(card._location.hemisphere).toBe("south");
      expect(card._location.name).toBe("Montevideo");
      card.remove();
    });

    it("config.location with only latitude set is ignored, falls back to HA", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: 51.5, longitude: -0.1 } };
      card.setConfig({ location: { latitude: -34.9 } });
      card._render();
      expect(card._location.data?.lat).toBe(51.5);
      expect(card._location.data?.lon).toBe(-0.1);
      expect(card._location.hemisphere).toBe("north");
      card.remove();
    });

    it("config.location with out-of-range latitude is ignored, falls back to HA", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: 51.5, longitude: -0.1 } };
      card.setConfig({ location: { latitude: 200, longitude: -56.2 } });
      card._render();
      expect(card._location.data?.lat).toBe(51.5);
      expect(card._location.data?.lon).toBe(-0.1);
      card.remove();
    });

    it("config.location with out-of-range longitude is ignored, falls back to HA", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: 51.5, longitude: -0.1 } };
      card.setConfig({ location: { latitude: -34.9, longitude: -200 } });
      card._render();
      expect(card._location.data?.lat).toBe(51.5);
      expect(card._location.data?.lon).toBe(-0.1);
      card.remove();
    });

    it("config.location override switches timezone to a longitude-derived offset zone", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: 41.9, longitude: -87.6, time_zone: "America/Chicago" } };
      card.setConfig({ location: { latitude: 51.5, longitude: -0.1278, name: "London" } });
      card._render();
      expect(card._location.data?.timezone).toBe("Etc/GMT+0");
      expect(card._location.data?.zoneOverride).toBe(true);
      card.remove();
    });

    it("no config.location keeps HA's timezone", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: 41.9, longitude: -87.6, time_zone: "America/Chicago" } };
      card.setConfig({});
      card._render();
      expect(card._location.data?.timezone).toBe("America/Chicago");
      expect(card._location.data?.zoneOverride).toBe(false);
      card.remove();
    });

    it("no config.location falls back to HA lat/lon/name", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: 51.5, longitude: -0.1, location_name: "London" } };
      card.setConfig({});
      expect(card._location.data?.lat).toBe(51.5);
      expect(card._location.data?.lon).toBe(-0.1);
      expect(card._location.name).toBe("London");
      card.remove();
    });
  });

  describe("proxy getters before first render", () => {
    it("return safe defaults when _viewState is null", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      // Card created but never mounted — _viewState is null
      expect(card._zoom.zoomLevel).toBeNull();
    });
  });

  describe("internal method null guards", () => {
    it("_zoom.advancePeriodic is a no-op before the view is initialized", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      expect(() => card._zoom.advancePeriodic()).not.toThrow();
    });

    it("_zoom.zoomIn is a no-op before the view is initialized", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      expect(() => card._zoom.zoomIn()).not.toThrow();
    });

    it("_zoom.zoomOut is a no-op before the view is initialized", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      expect(() => card._zoom.zoomOut()).not.toThrow();
    });

    it("disconnectedCallback is safe before connectedCallback", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      expect(() => card.disconnectedCallback()).not.toThrow();
    });

    it("setConfig without debug leaves the debug timer alone", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      const start = vi.spyOn(card, "_startDebugTimer");
      card.setConfig({});
      expect(start).not.toHaveBeenCalled();
    });

    it("a never-connected card removes no visibility listener", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      const remove = vi.spyOn(document, "removeEventListener");
      card.disconnectedCallback();
      expect(remove.mock.calls.filter(([type]) => type === "visibilitychange")).toEqual([]);
      remove.mockRestore();
    });

    it("updated mounts no view without a #solar-view container", () => {
      const card = createAndMount();
      const mount = vi.spyOn(card._solarView, "mount");
      const find = vi.spyOn(card.shadowRoot, "getElementById").mockReturnValue(null);
      card.updated();
      expect(find).toHaveBeenCalledWith("solar-view");
      expect(mount).not.toHaveBeenCalled();
      card.remove();
    });

    it("updated removes a theme override variable the theme leaves unset", () => {
      const card = createAndMount();
      const remove = vi.spyOn(card.style, "removeProperty");
      card.updated();
      expect(remove).toHaveBeenCalledWith("--divider-color");
      card.remove();
    });
  });

  describe("southern hemisphere", () => {
    it("sets hemisphere to south when lat is negative", () => {
      const card = createAndMount();
      card.hass = { config: { latitude: -33.9, longitude: 151.2 } }; // Sydney
      expect(card._location.hemisphere).toBe("south");
      card.remove();
    });
  });
});
