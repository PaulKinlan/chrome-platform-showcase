// Page-side helpers for the v163 "Navigation URLs for web notifications" pages.
(function () {
  "use strict";
  var SCOPE = "/v163/navigation-urls-for-web-notifications/";

  // Exact surface, two ways. Neither creates a notification.
  //  1. attribute: "navigate" in Notification.prototype (the IDL attribute that reflects the URL)
  //  2. dictionary: does the browser read options.navigate when converting NotificationOptions?
  //     A getter records the read. An unknown dictionary member is never read, so this can be false.
  function probe() {
    var out = { notification: typeof Notification === "function", attribute: false, actionsAttr: false, dictionaryRead: false, permission: null };
    if (!out.notification) return out;
    out.attribute = "navigate" in Notification.prototype;
    out.permission = Notification.permission;
    // WebIDL converts dictionary members in lexicographic order (..., lang, navigate, renotify, ...)
    // and before any permission check. Getters record each read, and "renotify" throws, so the
    // conversion stops right after "navigate" and no notification is ever created. "lang" is a
    // control member every browser reads.
    var reads = [];
    var STOP = new Error("probe-stop");
    var opts = {};
    Object.defineProperty(opts, "lang", { get: function () { reads.push("lang"); return ""; }, enumerable: true });
    Object.defineProperty(opts, "navigate", { get: function () { reads.push("navigate"); return "probe-target"; }, enumerable: true });
    Object.defineProperty(opts, "renotify", { get: function () { reads.push("renotify"); throw STOP; }, enumerable: true });
    var thrown = null;
    try {
      var n = new Notification("probe", opts);
      if (n && n.close) n.close(); // only reached if a browser skipped renotify
    } catch (e) { thrown = e; }
    out.stoppedByProbe = thrown === STOP;
    out.readOrder = reads.join(",");
    out.dictionaryRead = reads.indexOf("navigate") !== -1;
    out.dictionaryControl = reads.indexOf("lang") !== -1;
    return out;
  }

  function tier(p) {
    if (!p.notification) return "unsupported";
    if (p.attribute) return "supported";
    if (p.dictionaryRead) return "partial";
    return "unsupported";
  }

  function describeTier(p) {
    if (!p.notification) return "This browser has no Notification constructor here.";
    var t = tier(p);
    var base = "Notification.prototype.navigate: " + (p.attribute ? "present" : "absent") + "; NotificationOptions.navigate read during conversion: " + (p.dictionaryRead ? "yes" : "no") + " (control member lang read: " + (p.dictionaryControl ? "yes" : "no") + "). ";
    if (t === "supported") return base + "This browser implements navigation URLs.";
    if (t === "partial") return base + "The option is recognised, but the attribute is missing, so the URL cannot be read back.";
    return base + "This browser ignores navigate: clicks will only reach your notificationclick handler.";
  }

  function reportSupport(p) {
    var t = tier(p);
    window.showcaseTelemetry?.support("Notification navigate (NotificationOptions.navigate + Notification.navigate)", t === "partial" ? "unsupported" : t, { attribute: p.attribute, dictionaryRead: p.dictionaryRead });
    return t;
  }

  var regPromise = null;
  function registration() {
    if (!("serviceWorker" in navigator)) return Promise.reject(new Error("no service worker support"));
    if (!regPromise) {
      regPromise = navigator.serviceWorker.register(SCOPE + "notify-sw.js", { scope: SCOPE })
        .then(function () { return navigator.serviceWorker.ready; });
    }
    return regPromise;
  }

  function ensurePermission() {
    if (Notification.permission === "granted") return Promise.resolve("granted");
    if (Notification.permission === "denied") return Promise.resolve("denied");
    return Notification.requestPermission();
  }

  // Show a persistent notification and read it back with getNotifications(), so the page can
  // print what the browser stored (navigate on the notification and on each action).
  function showAndReadBack(title, options) {
    return registration().then(function (reg) {
      return reg.showNotification(title, options).then(function () {
        return reg.getNotifications({ tag: options.tag });
      }).then(function (list) {
        var n = list[list.length - 1];
        if (!n) return { shown: false };
        return {
          shown: true,
          navigate: "navigate" in n ? n.navigate : undefined,
          actions: (n.actions || []).map(function (a) { return { action: a.action, title: a.title, navigate: "navigate" in a ? a.navigate : undefined }; }),
          maxActions: Notification.maxActions,
        };
      });
    });
  }

  function replayClick(tag, action) {
    return registration().then(function (reg) { reg.active.postMessage({ cmd: "replay-click", tag: tag, action: action || "" }); });
  }

  // Where did this visit come from? The fallback handler adds ?via=notificationclick; the
  // notification's own navigate URL carries ?via=navigate.
  function arrival() {
    var q = new URLSearchParams(location.search);
    return q.get("via") ? { via: q.get("via"), id: q.get("id"), view: q.get("view") } : null;
  }

  window.notifyLab = { probe: probe, tier: tier, describeTier: describeTier, reportSupport: reportSupport, registration: registration, ensurePermission: ensurePermission, showAndReadBack: showAndReadBack, replayClick: replayClick, arrival: arrival, SCOPE: SCOPE };
})();
