// Shared helpers for the v156 "Dispatch error event instead of throwing for cross-origin worker script URLs"
// pages. workerLab.attempt is self-contained (no closures) so the failure matrix can inject its source into
// sandboxed and CSP-restricted iframes and into a worker, and run exactly the same code there.
window.workerLab = (() => {
  // A cross-origin script URL. It is never fetched: both the old throw and the new error event happen
  // before any request is made (checked with Playwright on Chrome 158, 2026-12-18).
  const CROSS_ORIGIN_URL = "https://example.com/showcase/worker.js";
  const OK_URL = new URL("../ok-worker.js", document.baseURI).href;

  // Construct a worker of `kind` ("classic" | "module" | "shared") for `url` and report what happened:
  // threw synchronously, fired an error event, started and sent "ready", or nothing within `timeout` ms.
  function attempt(kind, url, timeout) {
    timeout = timeout || 3000;
    const t0 = performance.now();
    let w;
    try {
      if (kind === "shared") w = new SharedWorker(url);
      else if (kind === "module") w = new Worker(url, { type: "module" });
      else w = new Worker(url);
    } catch (e) {
      return Promise.resolve({ kind, outcome: "threw", name: e.name, message: e.message, ms: Math.round(performance.now() - t0) });
    }
    const syncMs = Math.round(performance.now() - t0);
    return new Promise((resolve) => {
      let settled = false;
      const done = (r) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          if (w.port) w.port.close();
          else w.terminate();
        } catch (_) { /* already gone */ }
        r.kind = kind;
        r.syncMs = syncMs;
        r.ms = Math.round(performance.now() - t0);
        resolve(r);
      };
      const timer = setTimeout(() => done({ outcome: "silent" }), timeout);
      // Attached after the constructor returned: the spec queues the error event as a task, so this
      // listener still sees it.
      w.addEventListener("error", (e) => {
        done({ outcome: "event", eventClass: e.constructor.name, type: e.type, cancelable: e.cancelable, bubbles: e.bubbles, message: e.message || "" });
      });
      const port = w.port || w;
      port.onmessage = (e) => done({ outcome: "ran", data: e.data && e.data.type });
      if (w.port) w.port.start();
    });
  }

  function describe(r) {
    if (r.outcome === "threw") return "threw " + r.name + " synchronously";
    if (r.outcome === "event") return "returned a worker, then fired an \"error\" " + r.eventClass + " after " + r.ms + " ms";
    if (r.outcome === "ran") return "started and replied \"" + r.data + "\" after " + r.ms + " ms";
    return "returned a worker, then nothing for " + r.ms + " ms";
  }

  // The order this browser uses for a cross-origin script URL, from a real constructor call:
  // "threw" (old Chrome) or "event" (the spec, Firefox, Safari, Chrome with the flag).
  let probed = null;
  async function probeOrder() {
    if (probed) return probed;
    const r = await attempt("classic", CROSS_ORIGIN_URL, 3000);
    const order = r.outcome === "threw" && r.name === "SecurityError" ? "threw" : r.outcome === "event" ? "event" : "unexpected";
    probed = { order, result: r };
    window.showcaseTelemetry?.support(
      "Worker constructor: cross-origin script URL fires error event",
      order === "event" ? "supported" : order === "threw" ? "unsupported" : "error",
      { outcome: r.outcome, name: r.name || r.eventClass || null, flag: "NoSynchronousThrowForCrossOriginBlockedWorker" },
    );
    return probed;
  }

  function banner(el, p) {
    if (!el) return;
    el.dataset.tier = p.order === "event" ? "supported" : "missing";
    el.textContent = p.order === "event"
      ? "This browser: new Worker(cross-origin URL) returned a worker and fired an error event (the spec order)."
      : p.order === "threw"
      ? "This browser: new Worker(cross-origin URL) threw SecurityError synchronously (the old Chrome order)."
      : "This browser: unexpected result, " + describe(p.result) + ".";
  }

  return { CROSS_ORIGIN_URL, OK_URL, attempt, describe, probeOrder, banner };
})();
