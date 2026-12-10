// Shared helpers for the v162 "Required RTCSessionDescriptionInit.type" pages.
(() => {
  const FLAG = "RTCRequireSessionDescriptionType";

  // The cheapest exact probe: the RTCSessionDescription constructor takes an
  // RTCSessionDescriptionInit, so a dictionary without `type` must throw TypeError.
  // It has no side effects and needs no peer connection.
  function probe() {
    if (typeof RTCSessionDescription !== "function") {
      return { state: "missing", detail: "RTCSessionDescription is not defined" };
    }
    try {
      const d = new RTCSessionDescription({ sdp: "" });
      return { state: "legacy", detail: "constructed; type = " + JSON.stringify(d.type) };
    } catch (err) {
      if (err instanceof TypeError) return { state: "required", detail: err.message };
      return { state: "error", detail: err.name + ": " + err.message };
    }
  }

  function paintBanner(r) {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    line.textContent = {
      required: "This browser requires type: new RTCSessionDescription({ sdp: \"\" }) threw TypeError.",
      legacy: "This browser still accepts a missing type: new RTCSessionDescription({ sdp: \"\" }) returned an object whose type is null. Turn on the flag to see the spec behaviour.",
      missing: "This browser has no RTCSessionDescription (no WebRTC).",
      error: "The probe threw something other than TypeError: " + r.detail,
    }[r.state];
    banner.dataset.tier = r.state === "required" ? "supported" : r.state === "legacy" ? "flag" : "missing";
  }

  function report(r) {
    const state = r.state === "required" ? "supported" : r.state === "legacy" ? "flag" : r.state === "missing" ? "unsupported" : "error";
    window.showcaseTelemetry?.support("RTCSessionDescriptionInit.type required", state, r);
  }

  // Run fn and describe the outcome as { kind, text }.
  async function outcome(fn) {
    try {
      const v = await fn();
      return { kind: "ok", text: v === undefined ? "resolved" : "ok: " + (typeof v === "string" ? v : JSON.stringify(v)) };
    } catch (err) {
      return { kind: err?.name ?? "throw", text: (err?.name ?? "throw") + ": " + (err?.message ?? String(err)) };
    }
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

  const result = probe();
  paintBanner(result);
  report(result);
  window.sdLab = { FLAG, probe, result, outcome, renderChecks };
})();
