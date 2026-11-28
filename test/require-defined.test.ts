import { describe, expect, it } from "vitest";
import { requireDefined } from "../src/require-defined.js";

describe("requireDefined", () => {
  it("returns the value unchanged, including falsy values", () => {
    expect(requireDefined(0)).toBe(0);
    expect(requireDefined("")).toBe("");
    expect(requireDefined(false)).toBe(false);
  });

  it("throws on undefined and names the value", () => {
    expect(() => requireDefined(undefined, "earth")).toThrow(
      "expected earth to be defined, got undefined"
    );
  });

  it("throws on null with a default name", () => {
    expect(() => requireDefined(null)).toThrow("expected value to be defined, got null");
  });
});
