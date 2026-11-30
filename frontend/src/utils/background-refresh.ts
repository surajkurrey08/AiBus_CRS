export function backgroundRefresh(signal: AbortSignal, refresh: () => Promise<void>, interval = 5000) {
  let busy = false;
  let pending = false;
  const run = async () => {
    if (signal.aborted || document.visibilityState === "hidden") return;
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    try {
      await refresh();
    } catch {
      // Keep the last successful result and retry on the next tick.
    } finally {
      busy = false;
      if (pending) {
        pending = false;
        void run();
      }
    }
  };
  const timer = setInterval(() => void run(), interval);
  document.addEventListener("visibilitychange", run);
  document.addEventListener("booking.data.changed", run);
  signal.addEventListener("abort", () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", run);
    document.removeEventListener("booking.data.changed", run);
  }, { once: true });
}
