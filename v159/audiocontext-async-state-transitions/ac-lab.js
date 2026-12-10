// Shared helpers for the v159 AudioContext async state transition pages.
// The probe needs user activation: without it Chrome's autoplay policy keeps every new
// AudioContext "suspended", so a page-load probe could not tell the two behaviours apart.
(() => {
  const FLAG = "AudioContextAsyncStateTransitions";

  // Construct inside a click and read state synchronously.
  //   "suspended" -> async transitions (spec, Firefox, Safari, Chrome with the flag)
  //   "running"   -> Chrome's legacy synchronous transition
  // Then check suspend(): a synchronous read right after the call is "running" under the
  // spec and "suspended" under the legacy behaviour. Both reads must agree.
  async function probe() {
    if (typeof AudioContext !== "function") {
      return { mode: "missing", detail: "AudioContext is not defined" };
    }
    const ctx = new AudioContext();
    const afterCtor = ctx.state;
    let mode;
    try {
      await waitFor(ctx, "running", 2000);
      const p = ctx.suspend();
      const afterSuspendCall = ctx.state;
      await p;
      const ctorAsync = afterCtor === "suspended";
      const suspendAsync = afterSuspendCall === "running";
      mode = ctorAsync && suspendAsync ? "async" : !ctorAsync && !suspendAsync ? "sync" : "mixed";
      return { mode, afterCtor, afterSuspendCall };
    } catch (err) {
      return { mode: "blocked", afterCtor, detail: err.message };
    } finally {
      ctx.close().catch(() => {});
    }
  }

  // Resolve when ctx.state === target, via statechange; reject after ms.
  function waitFor(ctx, target, ms) {
    if (ctx.state === target) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        ctx.removeEventListener("statechange", on);
        reject(new Error("state stayed " + ctx.state + " for " + ms + " ms (no user activation, or no audio output)"));
      }, ms);
      function on() {
        if (ctx.state === target) {
          clearTimeout(t);
          ctx.removeEventListener("statechange", on);
          resolve();
        }
      }
      ctx.addEventListener("statechange", on);
    });
  }

  function paintBanner(r) {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    const text = {
      async: "This browser changes state asynchronously (spec behaviour): new AudioContext() read \"" + r.afterCtor + "\", and state read \"" + r.afterSuspendCall + "\" right after suspend().",
      sync: "This browser changes state synchronously (Chrome's legacy behaviour): new AudioContext() read \"" + r.afterCtor + "\", and state read \"" + r.afterSuspendCall + "\" right after suspend(). Turn on the flag to see the spec behaviour.",
      mixed: "Mixed result: constructor read \"" + r.afterCtor + "\", suspend() read \"" + r.afterSuspendCall + "\". Only one of the two transitions is asynchronous here.",
      blocked: "Could not finish the probe: " + r.detail + ".",
      missing: "This browser has no AudioContext.",
    }[r.mode];
    line.textContent = text;
    banner.dataset.tier = r.mode === "async" ? "supported" : r.mode === "sync" ? "flag" : "missing";
  }

  let reported = false;
  function report(r) {
    if (reported) return;
    reported = true;
    const state = r.mode === "async" ? "supported" : r.mode === "sync" ? "flag" : r.mode === "missing" ? "unsupported" : "error";
    window.showcaseTelemetry?.support("AudioContext async state transitions", state, r);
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

  // Wire a "Probe this browser" button, if the page has one.
  document.getElementById("probe")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    const r = await probe();
    paintBanner(r);
    report(r);
    e.target.disabled = false;
  });

  window.acLab = { FLAG, probe, waitFor, paintBanner, report, renderChecks };
})();
