import { afterEach, describe, expect, it, vi } from "vitest";
import { requireDefined } from "../src/require-defined.js";

describe("src/index.js bootstrap", () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    delete (window as { customCards?: unknown }).customCards;
  });

  it("defines ha-planetary-solar-system-card as a custom element", async () => {
    const define = vi.fn();
    vi.stubGlobal("customElements", { define, get: vi.fn(() => undefined) });
    await import("../src/index.js");
    expect(define).toHaveBeenCalledWith("ha-planetary-solar-system-card", expect.any(Function));
  });

  it("creates window.customCards when absent and pushes card metadata", async () => {
    vi.stubGlobal("customElements", { define: vi.fn(), get: vi.fn(() => undefined) });
    // window.customCards is undefined — exercises the `|| []` branch
    await import("../src/index.js");
    expect(Array.isArray(window.customCards)).toBe(true);
    const entry = window.customCards.find((c) => c.type === "ha-planetary-solar-system-card");
    expect(entry).toBeDefined();
    expect(requireDefined(entry).name).toBe("Solar View Card");
    expect(typeof requireDefined(entry).description).toBe("string");
    // HA card picker renders a live preview only when this is true
    expect(requireDefined(entry).preview).toBe(true);
  });

  it("appends to a pre-existing window.customCards array", async () => {
    vi.stubGlobal("customElements", { define: vi.fn(), get: vi.fn(() => undefined) });
    window.customCards = [{ type: "pre-existing-card" } as (typeof window.customCards)[number]];
    await import("../src/index.js");
    // Must have kept the pre-existing entry and added the new one
    expect(window.customCards.length).toBeGreaterThan(1);
    expect(requireDefined(window.customCards[0]).type).toBe("pre-existing-card");
  });
});
