import { describe, expect, it } from "vitest";
import { needsRebalance, positionFor } from "./index";

describe("positionFor", () => {
  it("returns 1 for an empty column", () => {
    expect(positionFor(null, null)).toBe(1);
  });

  it("goes after the last card", () => {
    expect(positionFor(5, null)).toBe(6);
  });

  it("goes before the first card", () => {
    expect(positionFor(null, 5)).toBe(4);
  });

  it("goes between two neighbours", () => {
    expect(positionFor(1, 2)).toBe(1.5);
  });

  it("stays strictly ordered after 40 halvings", () => {
    let hi = 2;
    for (let i = 0; i < 40; i++) hi = positionFor(1, hi);
    expect(hi).toBeGreaterThan(1);
    expect(hi).toBeLessThan(2);
  });

  it("needs a rebalance after 20 halvings of a gap of 1", () => {
    let hi = 2;
    let moves = 0;
    while (!needsRebalance(hi - 1)) {
      hi = positionFor(1, hi);
      moves++;
    }
    expect(moves).toBe(20);
  });
});