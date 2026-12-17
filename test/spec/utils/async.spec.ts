import { describe, expect, it } from "vitest";
import { MAX_RECONNECT_DELAY, calculateDelay } from "../../../src/utils/async";

describe("calculateDelay", () => {
  it("doubles with each attempt", () => {
    expect(Math.floor(calculateDelay({ attemptCount: 1 }) / 1000)).toBe(2);
    expect(Math.floor(calculateDelay({ attemptCount: 3 }) / 1000)).toBe(8);
  });

  it("stops growing at MAX_RECONNECT_DELAY", () => {
    for (const attemptCount of [9, 13, 40, 1000]) {
      const delay = calculateDelay({ attemptCount });
      expect(delay).toBeGreaterThanOrEqual(MAX_RECONNECT_DELAY);
      expect(delay).toBeLessThan(MAX_RECONNECT_DELAY + 100);
    }
  });
});
