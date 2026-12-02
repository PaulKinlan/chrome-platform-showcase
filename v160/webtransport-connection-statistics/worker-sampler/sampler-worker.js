// Dedicated worker that owns its own WebTransport session and samples
// getStats() on a timer. Timestamps are absolute (timeOrigin + now()) so the
// page can line them up with samples taken on the main thread.
"use strict";

let stopRequested = false;

self.onmessage = async (event) => {
  const msg = event.data || {};
  if (msg.type === "stop") {
    stopRequested = true;
    return;
  }
  if (msg.type !== "start") return;
  stopRequested = false;
  const hasGetStats = typeof WebTransport === "function" &&
    typeof WebTransport.prototype.getStats === "function";
  if (!hasGetStats) {
    self.postMessage({
      type: "error",
      error: typeof WebTransport === "function"
        ? "WebTransport exists in this worker but getStats() does not."
        : "WebTransport is not exposed in this worker.",
    });
    return;
  }
  const options = {};
  if (msg.hash) options.serverCertificateHashes = [{ algorithm: "sha-256", value: msg.hash }];
  const transport = new WebTransport(msg.url, options);
  transport.closed.catch(() => {});
  try {
    await transport.ready;
  } catch (e) {
    self.postMessage({ type: "error", error: e.name + ": " + e.message });
    return;
  }
  // --- demo ---
  const samples = [];
  const started = performance.timeOrigin + performance.now();
  while (!stopRequested && performance.timeOrigin + performance.now() - started < msg.durationMs) {
    const stats = await transport.getStats();
    samples.push({ t: performance.timeOrigin + performance.now(), rtt: stats.smoothedRtt ?? null });
    await new Promise((resolve) => setTimeout(resolve, msg.intervalMs));
  }
  // --- /demo ---
  transport.close();
  self.postMessage({ type: "done", samples });
};
