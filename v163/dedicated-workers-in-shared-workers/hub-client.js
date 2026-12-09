// Page-side helpers for the v163 "Dedicated workers in shared workers" pages.
(function () {
  "use strict";
  var HUB = "/v163/dedicated-workers-in-shared-workers/hub-worker.js";

  // Each page load gets its own hub instance (the name is part of the SharedWorker key), so a
  // stale hub from an earlier visit cannot answer.
  function connect(name) {
    if (typeof SharedWorker !== "function") return null;
    var sw = new SharedWorker(HUB, { name: name });
    var listeners = [];
    sw.port.onmessage = function (ev) { listeners.forEach(function (fn) { fn(ev.data); }); };
    sw.port.start();
    return {
      port: sw.port,
      worker: sw,
      on: function (fn) { listeners.push(fn); },
      send: function (msg, transfer) { sw.port.postMessage(msg, transfer || []); },
      once: function (ev, timeoutMs) {
        return new Promise(function (resolve) {
          var done = false;
          var t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, timeoutMs || 5000);
          listeners.push(function (d) { if (!done && d && d.ev === ev) { done = true; clearTimeout(t); resolve(d); } });
        });
      },
    };
  }

  function probeText(r) {
    if (!r) return "The shared worker did not answer.";
    if (r.typeofWorker !== "function") {
      return "Inside " + r.global + ", typeof Worker is \"" + r.typeofWorker + "\"" + (r.error ? " and new Worker() threw " + r.error.name + ": " + r.error.message : "") + ".";
    }
    if (r.constructed && r.childReply && r.childReply.ev === "pong") {
      return "Inside " + r.global + ", new Worker(\"child-worker.js\") succeeded and the child answered from " + r.childReply.global + ".";
    }
    return "Inside " + r.global + ", Worker exists but the child did not answer: " + (r.error ? r.error.name + ": " + r.error.message : String(r.childReply));
  }

  function reportSupport(r) {
    var state = !r ? "error" : r.typeofWorker === "function" && r.childReply && r.childReply.ev === "pong" ? "supported" : r.typeofWorker === "function" ? "error" : "unsupported";
    window.showcaseTelemetry?.support("Worker constructor in SharedWorkerGlobalScope", state, { typeofWorker: r && r.typeofWorker });
    return state;
  }

  window.hubClient = { connect: connect, probeText: probeText, reportSupport: reportSupport, HUB: HUB };
})();
