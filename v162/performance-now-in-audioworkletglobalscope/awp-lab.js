// Shared helpers for the v162 "performance.now() in AudioWorkletGlobalScope" pages.
//
// Every page keeps its AudioWorkletProcessor source in an inline
// <script type="text/plain" class="worklet-src"> block, so the code the page
// shows is the code the audio thread runs: loadInlineModule() turns that text
// into a Blob URL and passes it to audioWorklet.addModule().
(() => {
  const PROBE_SRC = `
    const evalNow = typeof globalThis.performance?.now === "function" ? globalThis.performance.now() : null;
    registerProcessor("awp-probe", class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.port.onmessage = () => {
          const p = globalThis.performance;
          this.port.postMessage({
            typeofPerformance: typeof p,
            typeofWorkletPerformance: typeof globalThis.WorkletPerformance,
            isWorkletPerformance: typeof globalThis.WorkletPerformance === "function" && p instanceof globalThis.WorkletPerformance,
            now: typeof p?.now === "function" ? p.now() : null,
            evalNow,
          });
        };
      }
      process() { return false; }
    });`;

  function blobModule(src) {
    return URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
  }

  async function loadInlineModule(ctx, selector = ".worklet-src") {
    const src = [...document.querySelectorAll(selector)].map((s) => s.textContent).join("\n");
    const url = blobModule(src);
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Request/response over a processor's MessagePort, matched by id, with a
  // timeout so a silent worklet cannot leave a control stuck.
  let nextId = 1;
  function ask(port, command, extra = {}, timeoutMs = 4000) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        port.removeEventListener("message", onMessage);
        reject(new Error("The worklet did not answer '" + command + "' within " + timeoutMs + " ms"));
      }, timeoutMs);
      function onMessage(e) {
        if (e.data?.id !== id) return;
        clearTimeout(timer);
        port.removeEventListener("message", onMessage);
        if (e.data.error) reject(new Error(e.data.error));
        else resolve(e.data);
      }
      port.addEventListener("message", onMessage);
      port.start();
      port.postMessage({ id, command, ...extra });
    });
  }

  // Exact probe: load a module into an OfflineAudioContext (no autoplay gate),
  // ask the processor for globalThis.performance.now(), and check that the
  // value lands between two Window performance.now() readings taken around
  // the round trip. A missing attribute returns "flag"; a value outside the
  // bracket returns "error". Either way the probe can return false.
  async function probe() {
    if (typeof OfflineAudioContext !== "function" || typeof AudioWorkletNode !== "function") {
      return { state: "unsupported", detail: "AudioWorklet is not available in this context" };
    }
    if (!window.isSecureContext) return { state: "unsupported", detail: "AudioWorklet needs a secure context" };
    const ctx = new OfflineAudioContext(1, 128, 48000);
    const url = blobModule(PROBE_SRC);
    try {
      await ctx.audioWorklet.addModule(url);
      const node = new AudioWorkletNode(ctx, "awp-probe");
      const before = performance.now();
      const r = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("probe timed out")), 4000);
        node.port.onmessage = (e) => {
          clearTimeout(t);
          resolve(e.data);
        };
        node.port.postMessage("probe");
      });
      const after = performance.now();
      r.before = before;
      r.after = after;
      if (r.typeofPerformance === "undefined") {
        return { state: "flag", detail: "globalThis.performance is undefined in AudioWorkletGlobalScope", raw: r };
      }
      // 0.1 ms slack for the 100 us coarsening applied to both clocks.
      const inBracket = typeof r.now === "number" && r.now >= before - 0.1 && r.now <= after + 0.1;
      if (r.isWorkletPerformance && inBracket) {
        return { state: "supported", detail: "worklet performance.now() = " + fmt(r.now) + " ms, between Window readings " + fmt(before) + " and " + fmt(after), raw: r };
      }
      return { state: "error", detail: "performance is " + r.typeofPerformance + ", now() = " + r.now + ", Window bracket " + fmt(before) + "-" + fmt(after), raw: r };
    } catch (e) {
      return { state: "error", detail: e.name + ": " + e.message };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function paintBanner(r) {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    line.textContent = {
      supported: "This browser exposes performance.now() to AudioWorklet code: " + r.detail + ".",
      flag: "This browser runs AudioWorklet but " + r.detail + ". Launch Chrome with --enable-blink-features=AudioWorkletPerformance to run the live parts of this page; controls that need it say so instead of showing a fake value.",
      unsupported: "This page cannot run here: " + r.detail + ".",
      error: "The probe ran but did not get the expected result: " + r.detail + ".",
    }[r.state];
    banner.dataset.tier = r.state === "supported" ? "supported" : r.state === "flag" ? "flag" : "missing";
  }

  function fmt(v, digits = 3) {
    return typeof v === "number" && Number.isFinite(v) ? v.toFixed(digits) : String(v);
  }

  function renderChecks(id, rows) {
    const body = document.getElementById(id);
    body.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      for (const v of [r.check, r.expected, r.measured]) {
        const td = document.createElement("td");
        td.textContent = v;
        tr.append(td);
      }
      const td = document.createElement("td");
      td.className = r.pass ? "pass" : "fail";
      td.textContent = r.pass ? "pass" : "fail";
      tr.append(td);
      body.append(tr);
    }
  }

  const lab = { probe, paintBanner, loadInlineModule, ask, fmt, renderChecks, result: null, supported: false };
  lab.ready = probe().then((r) => {
    lab.result = r;
    lab.supported = r.state === "supported";
    paintBanner(r);
    window.showcaseTelemetry?.support("AudioWorkletGlobalScope.performance.now", r.state, { detail: r.detail });
    return r;
  });
  window.awpLab = lab;
})();
