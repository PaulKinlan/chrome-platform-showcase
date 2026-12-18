// Shared probe for the v162 "Send Sec-CH-UA-Model client hint for hybrid desktop/mobile devices" pages
// (classic script, defines window.uaModel).
//
// What changed: on Desktop Android (Android running in a desktop form factor), Chrome used to send
// Sec-CH-UA-Model: "" like desktop Chrome. With base::Feature kAndroidDesktopUAModel (chrome://flags/#android-desktop-ua-model,
// CL 8551518, merged 2026-10-19, disabled by default on main on 2026-12-16) it sends the device model. Phones and
// tablets in mobile mode always sent it; Windows, macOS, Linux and ChromeOS send "".
//
// Every page of this feature (except frame-opt-in/) is served with Accept-CH and Critical-CH: Sec-CH-UA-Model by
// _server.ts, so the browser stores the opt-in for this origin. The probe fetches ./echo and reads the request headers
// the server saw. (An iframe cannot do the opt-in: Chrome ignores Accept-CH and Critical-CH on subframe navigations,
// measured on 158 and 162 on 2026-12-16; frame-opt-in/ shows it.) It never reads the user agent string. Outcomes (uaModel.ready resolves to):
//   "hybrid-model"     - Sec-CH-UA-Mobile ?0 with a non-empty model: the new behaviour (or a UA override)
//   "hybrid-no-model"  - platform "Android", Sec-CH-UA-Mobile ?0, empty model: Desktop Android without the change
//   "mobile"           - Sec-CH-UA-Mobile ?1: phones always send the model; the change does not apply
//   "desktop"          - any other platform with ?0: the model is "" by design; the change does not apply
//   "no-hints"         - the hint was not sent at all (no UA-CH support, or the opt-in was refused)
(function () {
  const BASE = "/v162/send-sec-ch-ua-model-client-hint-for-hybrid-desktop-mobile-devices/";

  function sf(v) {
    if (v === null || v === undefined) return null;
    const m = /^"((?:[^"\\]|\\.)*)"$/.exec(String(v).trim());
    return m ? m[1] : String(v);
  }

  // Navigate a hidden iframe to the opt-in route and resolve with what the server saw.
  function optIn(mode) {
    return new Promise((resolve, reject) => {
      const frame = document.createElement("iframe");
      frame.title = "Client hint opt-in (" + mode + ")";
      frame.setAttribute("aria-hidden", "true");
      frame.tabIndex = -1;
      frame.style.cssText = "position:absolute;inline-size:1px;block-size:1px;border:0;opacity:0;inset-inline-start:-9999px";
      const timer = setTimeout(() => { cleanup(); reject(new Error("opt-in frame did not answer")); }, 8000);
      function onMessage(e) {
        if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== "ua-model-optin") return;
        cleanup();
        resolve(e.data.data);
      }
      function cleanup() { clearTimeout(timer); removeEventListener("message", onMessage); frame.remove(); }
      addEventListener("message", onMessage);
      frame.src = BASE + "optin?mode=" + encodeURIComponent(mode) + "&t=" + Date.now();
      document.body.append(frame);
    });
  }

  async function echo() {
    const r = await fetch(BASE + "echo?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error("echo HTTP " + r.status);
    return r.json();
  }

  function classify(h) {
    const model = sf(h["Sec-CH-UA-Model"]);
    const mobile = h["Sec-CH-UA-Mobile"];
    const platform = sf(h["Sec-CH-UA-Platform"]);
    if (model === null) return "no-hints";
    if (mobile === "?1") return "mobile";
    if (model) return "hybrid-model";
    if (platform === "Android") return "hybrid-no-model";
    return "desktop";
  }

  const MESSAGES = {
    "hybrid-model": ["supported", "This device says it is not mobile (?0) and still sends a model: the Desktop Android behaviour this change adds (or a user-agent override)."],
    "hybrid-no-model": ["missing", "Desktop Android without the change: platform Android, ?0, empty model. Turn on chrome://flags/#android-desktop-ua-model."],
    "mobile": ["partial", "A mobile device (?1): phones always sent their model, so this change does not affect it."],
    "desktop": ["partial", "A desktop platform: the model is an empty string by design. The change only affects Desktop Android."],
    "no-hints": ["missing", "Sec-CH-UA-Model was not sent: this origin is not opted in yet (the frame-opt-in page does not send Accept-CH), or this browser does not support UA client hints."],
  };

  const ready = echo().then((data) => {
    const model = classify(data.hints);
    return { model, hints: data.hints, deviceModel: sf(data.hints["Sec-CH-UA-Model"]) };
  }).catch((e) => ({ model: "error", error: String(e && e.message || e), hints: {} }));

  ready.then((r) => {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (banner && line) {
      const [tier, text] = MESSAGES[r.model] || ["missing", "Probe failed: " + r.error];
      banner.dataset.tier = tier;
      line.textContent = text + " Sec-CH-UA-Model: " + (r.hints["Sec-CH-UA-Model"] ?? "(not sent)") + ", Sec-CH-UA-Mobile: " + (r.hints["Sec-CH-UA-Mobile"] ?? "(not sent)") + ", Sec-CH-UA-Platform: " + (r.hints["Sec-CH-UA-Platform"] ?? "(not sent)") + ".";
    }
    window.showcaseTelemetry?.support(
      "Sec-CH-UA-Model on Desktop Android",
      r.model === "hybrid-model" ? "supported" : r.model === "hybrid-no-model" ? "flag" : r.model === "error" ? "error" : "unsupported",
      { model: r.model, mobile: r.hints["Sec-CH-UA-Mobile"] ?? null, platform: r.hints["Sec-CH-UA-Platform"] ?? null, modelEmpty: r.deviceModel === "" },
    );
  });

  function renderRows(tbodyId, rows) {
    const tbody = document.getElementById(tbodyId);
    tbody.replaceChildren();
    for (const cells of rows) {
      const tr = document.createElement("tr");
      for (const v of cells) {
        const td = document.createElement("td");
        td.textContent = v;
        tr.append(td);
      }
      tbody.append(tr);
    }
  }

  function renderChecks(tbodyId, rows) {
    renderRows(tbodyId, rows.map((r) => [r.check, r.expected, r.measured]));
    const trs = document.getElementById(tbodyId).rows;
    rows.forEach((r, i) => {
      const td = document.createElement("td");
      td.className = r.pass ? "pass" : "fail";
      td.textContent = r.pass ? "pass" : "fail";
      trs[i].append(td);
    });
  }

  window.uaModel = { BASE, sf, optIn, echo, classify, ready, renderRows, renderChecks };
})();
