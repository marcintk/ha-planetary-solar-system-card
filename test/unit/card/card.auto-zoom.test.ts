import { afterEach, describe, expect, it, vi } from "vitest";
import { clickButton, dragView, setupCardTest } from "../../toolkit/card.js";

setupCardTest();

// auto_zoom: the periodic zoom cycle driven by periodic_zoom_change, and everything that
// suspends it until Home. The timer that drives it lives in card.auto-cycle.test.ts, and the
// contract between the two in card.auto-behaviour.test.ts.
describe("SolarViewCard auto_zoom", () => {
  // First on purpose: a broken constructor default is seen by nearly every test, and mutation
  // testing times out before reaching the assertion if it sits late in the run.
  describe("before any config", () => {
    it("starts with the default view settings", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      expect(card._theme).toBe("auto");
      expect(card._galleryPosition).toBe("overlay");
      expect(card._galleryShape).toBe("square");
      expect(card._mymoonTint).toBe(false);
      expect(card._eclipticView).toBe(false);
    });

    it("moves the view while the pointer is still down", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      document.body.appendChild(card);
      const svg = card.shadowRoot.querySelector("#solar-view svg");
      svg.getBoundingClientRect = () => ({ width: 400, height: 400 });
      svg.setPointerCapture = () => {};
      const viewBox = svg.getAttribute("viewBox");
      svg.dispatchEvent(new PointerEvent("pointerdown", { clientX: 200, clientY: 200 }));
      svg.dispatchEvent(new PointerEvent("pointermove", { clientX: 230, clientY: 240 }));
      expect(svg.getAttribute("viewBox")).not.toBe(viewBox);
      card.remove();
    });
  });

  describe("periodic_zoom_change configuration", () => {
    it("defaults to true when not set", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({});
      expect(card._zoom.periodicZoomChange).toBe(true);
    });

    it("is false when configured as false", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: false });
      expect(card._zoom.periodicZoomChange).toBe(false);
    });
  });

  describe("periodic zoom cycling", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("does not change zoom when periodic_zoom_change is false", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: false });
      document.body.appendChild(card);
      expect(card._zoom.zoomLevel).toBe(1);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(1);
      card.remove();
    });

    it("advances zoom by one level per tick", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true });
      document.body.appendChild(card);
      expect(card._zoom.zoomLevel).toBe(1);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(3);
      card.remove();
    });

    it("holds still when default_zoom leaves no room to cycle", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      // default_zoom 4 == the default periodic_zoom_max 4: the two ping-pong
      // endpoints coincide, so the cycle has nowhere to go.
      card.setConfig({ periodic_zoom_change: true, default_zoom: 4 });
      document.body.appendChild(card);
      expect(card._zoom.zoomLevel).toBe(4);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(4);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(4);
      card.remove();
    });

    it("updates zoom level display on auto-cycle", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true });
      document.body.appendChild(card);
      expect(card.shadowRoot.querySelector(".zoom-level").textContent).toBe("1");
      vi.advanceTimersByTime(60000);
      // Re-query after timer fires because _render() may rebuild the DOM
      expect(card.shadowRoot.querySelector(".zoom-level").textContent).toBe("2");
      card.remove();
    });

    it("a refresh tick leaves a hand-set zoom level alone", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true });
      document.body.appendChild(card);
      clickButton(card, "zoom-in");
      expect(card._zoom.zoomLevel).toBe(2);

      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      card.remove();
    });

    it("Now button resumes the auto-cycle from the default zoom", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true });
      document.body.appendChild(card);
      clickButton(card, "zoom-in");
      clickButton(card, "zoom-in");
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(3); // suspended by the manual zooms

      clickButton(card, "today");
      expect(card._zoom.zoomLevel).toBe(1);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      card.remove();
    });
  });

  describe("manual interaction suspends the periodic zoom cycle", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    function mountCycling() {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true });
      document.body.appendChild(card);
      return card;
    }

    for (const action of [
      "hour-back",
      "hour-forward",
      "day-back",
      "day-forward",
      "month-back",
      "month-forward",
    ]) {
      it(`${action} suspends the cycle until Home`, () => {
        vi.useFakeTimers();
        const card = mountCycling();
        clickButton(card, action);
        vi.advanceTimersByTime(60000);
        expect(card._zoom.zoomLevel).toBe(1);

        clickButton(card, "today");
        vi.advanceTimersByTime(60000);
        expect(card._zoom.zoomLevel).toBe(2);
        card.remove();
      });
    }

    it("dragging the view suspends the cycle", () => {
      vi.useFakeTimers();
      const card = mountCycling();
      dragView(card, 50, 0);

      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(1);
      card.remove();
    });

    it("replay does not suspend the cycle", () => {
      vi.useFakeTimers();
      const card = mountCycling();
      clickButton(card, "replay");
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      card.remove();
    });

    it("opening the gallery does not suspend the cycle", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true, gallery: { mode: "both" } });
      document.body.appendChild(card);
      clickButton(card, "gallery");
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      card.remove();
    });
  });

  describe("periodic_zoom_max configuration", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("turns around at the configured max level instead of MAX_ZOOM", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true, periodic_zoom_max: 3 });
      document.body.appendChild(card);
      expect(card._zoom.zoomLevel).toBe(1);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(3);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(2);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(1);
      card.remove();
    });

    it("defaults the far endpoint to MAX_ZOOM (4) when periodic_zoom_max is not set", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true });
      document.body.appendChild(card);
      vi.advanceTimersByTime(60000);
      vi.advanceTimersByTime(60000);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(4);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(3);
      card.remove();
    });

    it("defaults to MAX_ZOOM for invalid periodic_zoom_max values", () => {
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_max: "abc" });
      expect(card._zoom.periodicZoomMax).toBe(4);
      card.setConfig({ periodic_zoom_max: 2.5 });
      expect(card._zoom.periodicZoomMax).toBe(4);
      card.setConfig({ periodic_zoom_max: 1 });
      expect(card._zoom.periodicZoomMax).toBe(4);
      card.setConfig({ periodic_zoom_max: 5 });
      expect(card._zoom.periodicZoomMax).toBe(4);
    });

    it("has no effect when periodic_zoom_change is false", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: false, periodic_zoom_max: 3 });
      document.body.appendChild(card);
      expect(card._zoom.zoomLevel).toBe(1);
      vi.advanceTimersByTime(60000);
      expect(card._zoom.zoomLevel).toBe(1);
      card.remove();
    });
  });

  describe("animated zoom with periodic auto-cycle", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("auto-cycle updates zoom level display with animation enabled", () => {
      vi.useFakeTimers();
      const card = document.createElement("ha-planetary-solar-system-card-test");
      card.setConfig({ periodic_zoom_change: true, zoom_animate: true });
      document.body.appendChild(card);
      expect(card.shadowRoot.querySelector(".zoom-level").textContent).toBe("1");
      vi.advanceTimersByTime(60000);
      // Zoom level display should update immediately to target
      expect(card.shadowRoot.querySelector(".zoom-level").textContent).toBe("2");
      card.remove();
    });
  });
});
