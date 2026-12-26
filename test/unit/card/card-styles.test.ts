import { describe, expect, it, vi } from "vitest";

// Imported inside each test, not at the top: the stylesheet is built when the module is
// evaluated, and mutation testing can only attribute that to a test that triggers it.
async function loadStyleOf() {
  vi.resetModules();
  const { cardStyles } = await import("../../../src/card/card-styles");
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(cardStyles.cssText);
  const rules = Array.from(sheet.cssRules) as CSSStyleRule[];
  return (selector: string) => rules.find((rule) => rule.selectorText === selector)?.style;
}

describe("cardStyles", () => {
  it("lays the host out as a block that does not stretch to its grid row", async () => {
    const styleOf = await loadStyleOf();
    expect(styleOf(":host")?.display).toBe("block");
    expect(styleOf(":host")?.alignSelf).toBe("start");
  });

  it("hides the image frame until it is marked visible", async () => {
    const styleOf = await loadStyleOf();
    expect(styleOf(".image-view-frame")?.display).toBe("none");
    expect(styleOf(".image-view-frame.visible")?.display).toBe("block");
  });

  it.each([".gallery-thumb-tint", ".image-view-tint"])(
    "blends the %s layer with multiply, so the black surround stays black",
    async (selector) => {
      const styleOf = await loadStyleOf();
      expect(styleOf(selector)?.getPropertyValue("mix-blend-mode")).toBe("multiply");
    }
  );
});
