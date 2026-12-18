// Shared exact-surface probe for the v162 "Creating always-on-top windows" pages (classic script, defines window.aot).
//
// Proposal (w3c/window-management EXPLAINER_always_on_top.md, spec concept "always-on-top popup window"):
// window.open(url, name, "popup,width=..,height=..,alwaysOnTop=true") opens a standalone popup pinned above other
// windows when the opener has the window-management permission; otherwise a normal popup opens. The read-only
// window.alwaysOnTopPopup boolean says which one you got.
//
// Chromium: runtime feature WindowOpenAlwaysOnTop, status "test" on Win/Mac/Linux/ChromeOS and absent elsewhere
// (Android) on main, 2026-12-15. It is wired to a base::Feature, so --enable-features=WindowOpenAlwaysOnTop turns it on
// (measured on 158, 160 and 161); --enable-blink-features=WindowOpenAlwaysOnTop does NOT (161, measured), and neither
// does --enable-experimental-web-platform-features. chrome://flags/#window-open-always-on-top exists on desktop.
// Note: alwaysOnTopPopup lives on the window object itself, so `'alwaysOnTopPopup' in Window.prototype` (the explainer's
// detection snippet) is false even when the feature is on; this probe checks `'alwaysOnTopPopup' in window`.
(function () {
  const has = "alwaysOnTopPopup" in window;

  async function permissionState() {
    try { return (await navigator.permissions.query({ name: "window-management" })).state; } catch (e) { return "unknown (" + e.name + ")"; }
  }

  // The window-management prompt is triggered by getScreenDetails(); it needs a user gesture.
  async function requestPermission() {
    if (typeof window.getScreenDetails !== "function") return { ok: false, detail: "getScreenDetails() is not available" };
    try { await window.getScreenDetails(); return { ok: true, detail: await permissionState() }; } catch (e) { return { ok: false, detail: e.name + ": " + e.message }; }
  }

  function features(o) {
    const parts = ["popup"];
    if (o.width) parts.push("width=" + o.width);
    if (o.height) parts.push("height=" + o.height);
    if (o.left != null) parts.push("left=" + o.left);
    if (o.top != null) parts.push("top=" + o.top);
    if (o.alwaysOnTop) parts.push("alwaysOnTop=true");
    return parts.join(",");
  }

  // Open a popup and report what the browser gave back.
  function open(url, o) {
    const f = features(o || {});
    const w = window.open(url, (o && o.name) || "", f);
    if (!w) return { features: f, opened: false, alwaysOnTop: null, win: null };
    return { features: f, opened: true, alwaysOnTop: has ? w.alwaysOnTopPopup : null, win: w };
  }

  function renderChecks(tbodyId, checks) {
    const tb = document.getElementById(tbodyId);
    if (!tb) return;
    tb.replaceChildren();
    for (const c of checks) {
      const tr = document.createElement("tr");
      [c.check, c.expected, c.measured].forEach((v) => { const td = document.createElement("td"); td.textContent = v; tr.append(td); });
      const td = document.createElement("td");
      td.className = c.pass ? "pass" : "fail";
      td.textContent = c.pass ? "pass" : "fail";
      tr.append(td);
      tb.append(tr);
    }
  }

  const ready = permissionState().then((perm) => ({ has, perm, self: has ? window.alwaysOnTopPopup : null }));
  window.aot = { has, permissionState, requestPermission, open, features, renderChecks, ready };

  ready.then((r) => {
    window.aot.result = r;
    window.showcaseTelemetry?.support("window.open alwaysOnTop / Window.alwaysOnTopPopup", r.has ? (r.perm === "denied" ? "denied" : "supported") : "flag", r);
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = r.has ? "supported" : "missing";
    line.textContent = "This browser: window.alwaysOnTopPopup " + (r.has ? "exists (this tab: " + r.self + ")" : "is missing") + "; window-management permission: " + r.perm + ". " +
      (r.has ? (r.perm === "granted" ? "alwaysOnTop=true popups should open pinned." : "Grant window-management first, or popups open as normal windows.") : "Turn the feature on (desktop only) to try it; the pages still show the fallback a normal popup gives.");
  });
})();
