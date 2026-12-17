import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "../../src/client";
import { MAX_RECONNECT_DELAY } from "../../src/utils/async";

type Internals = { scheduleReconnect: () => void; attemptCount: number };

describe("reconnection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps a single reconnection loop when asked twice", async () => {
    const client = createClient({ username: "001A25123456", password: "x" });
    const connect = vi.spyOn(client, "connect").mockResolvedValue({} as never);
    const internals = client as unknown as Internals;
    // A failed handshake used to schedule from both its close handler and the
    // loop's catch, doubling the loops on every failure.
    internals.scheduleReconnect();
    internals.scheduleReconnect();
    await vi.advanceTimersByTimeAsync(10 * 1000);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("retries within MAX_RECONNECT_DELAY however many attempts failed", async () => {
    const client = createClient({ username: "001A25123456", password: "x" });
    const connect = vi.spyOn(client, "connect").mockResolvedValue({} as never);
    const internals = client as unknown as Internals;
    internals.attemptCount = 13;
    internals.scheduleReconnect();
    await vi.advanceTimersByTimeAsync(MAX_RECONNECT_DELAY + 100);
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
