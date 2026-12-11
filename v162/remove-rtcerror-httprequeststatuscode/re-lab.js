// Shared helpers for the v162 "Remove RTCError.httpRequestStatusCode" pages.
(() => {
  // Exact probe: is the attribute on RTCError.prototype, and does the constructor read the
  // RTCErrorInit member? After the removal, both answers are "no" (Firefox 155 already).
  function probe() {
    if (typeof RTCError !== "function") return { state: "missing", detail: "RTCError is not defined" };
    const onProto = "httpRequestStatusCode" in RTCError.prototype;
    const e = new RTCError({ errorDetail: "sctp-failure", httpRequestStatusCode: 404 });
    const read = e.httpRequestStatusCode;
    if (!onProto && read === undefined) return { state: "removed", onProto, read: "undefined" };
    if (onProto && read === 404) return { state: "present", onProto, read: String(read) };
    return { state: "error", onProto, read: String(read), detail: "attribute and dictionary member disagree" };
  }

  function paintBanner(r) {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    line.textContent = {
      removed: "This browser has no httpRequestStatusCode: not on RTCError.prototype, and the constructor ignores the RTCErrorInit member (reads undefined).",
      present: "This browser still has httpRequestStatusCode: it is on RTCError.prototype and new RTCError({ …, httpRequestStatusCode: 404 }) reads 404.",
      missing: "This browser has no RTCError interface.",
      error: "Unexpected: on prototype = " + r.onProto + ", value read = " + r.read + ".",
    }[r.state];
    banner.dataset.tier = r.state === "removed" ? "supported" : r.state === "present" ? "flag" : "missing";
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
  const state = result.state === "removed" ? "supported" : result.state === "present" ? "unsupported" : result.state === "missing" ? "unsupported" : "error";
  window.showcaseTelemetry?.support("RTCError.httpRequestStatusCode removed", state, result);
  window.reLab = { probe, result, renderChecks };
})();
