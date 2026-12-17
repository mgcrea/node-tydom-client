export const asyncWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Longest wait between two reconnection attempts. Without it the doubling ran
 * on to `setTimeout`'s own limit (~24 days): a dozen failures during a Delta
 * Dore outage left a client sleeping for hours after the service came back.
 */
export const MAX_RECONNECT_DELAY = 5 * 60 * 1000;

export const calculateDelay = ({ attemptCount }: { attemptCount: number }): number =>
  Math.min(1000 * Math.pow(2, Math.max(1, attemptCount)), MAX_RECONNECT_DELAY) +
  Math.random() * 100;
