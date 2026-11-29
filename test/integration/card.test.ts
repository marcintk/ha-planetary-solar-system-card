import { describe, expect, it } from "vitest";
import "../../src/index.js";

type Card = HTMLElement & {
  setConfig: (config: object) => void;
  getCardSize: () => number;
};

const tag = "ha-planetary-solar-system-card";
const makeCard = () => document.createElement(tag) as Card;

describe("card as Home Assistant sees it", () => {
  it("registers the element and its picker entry", () => {
    expect(customElements.get(tag)).toBeDefined();
    const entry = window.customCards?.find((c) => c.type === tag);
    expect(entry?.name).toBe("Solar View Card");
  });

  it("offers a stub config the card accepts", () => {
    const card = makeCard();
    const Card = customElements.get(tag) as unknown as { getStubConfig(): object };
    expect(() => card.setConfig(Card.getStubConfig())).not.toThrow();
  });

  it("renders the solar view once attached", () => {
    const card = makeCard();
    card.setConfig({ gallery: { mode: "none" } });
    document.body.append(card);
    expect(card.shadowRoot?.querySelector("#solar-view svg")).not.toBeNull();
    card.remove();
  });

  it("reports a fixed height in grid rows", () => {
    expect(makeCard().getCardSize()).toBe(6);
  });

  it("can be attached and detached", () => {
    const card = makeCard();
    card.setConfig({ gallery: { mode: "none" } });
    document.body.append(card);
    card.remove();
    expect(card.isConnected).toBe(false);
  });
});
