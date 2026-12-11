// Service worker for the v163 "Navigation URLs for web notifications" pages.
// Scope: /v163/navigation-urls-for-web-notifications/
//
// With the feature, a click on a notification (or an action) that has a navigation URL opens
// that URL and does NOT fire notificationclick. This handler is the fallback for everything
// else: browsers without the feature, and action buttons without a navigate URL (the spec makes
// those fall through to the click event on purpose).
"use strict";

const channel = new BroadcastChannel("notify-navigate-demo");
let replaying = false; // true only while the replay below dispatches a constructed event

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function describe(n) {
  return {
    title: n.title,
    tag: n.tag,
    navigate: "navigate" in n ? n.navigate : "(no navigate attribute)",
    actions: (n.actions || []).map((a) => ({ action: a.action, title: a.title, navigate: "navigate" in a ? a.navigate : "(absent)" })),
    data: n.data,
  };
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const data = n.data || {};
  const synthetic = replaying;
  const report = { ev: "notificationclick", action: event.action || "", synthetic, notification: describe(n) };
  n.close();
  // Actions handled without opening anything (e.g. "accept" on an invite).
  if (event.action && data.silentActions && data.silentActions.includes(event.action)) {
    report.handled = "handled in the service worker, no window opened";
    channel.postMessage(report);
    return;
  }
  // Today's way to open a destination: our own URL in data, opened by clients.openWindow().
  const target = (event.action && data.actionUrls && data.actionUrls[event.action]) || data.url;
  report.handled = target ? "fallback: clients.openWindow(" + target + ")" : "no destination";
  channel.postMessage(report);
  if (target && !synthetic) {
    const url = new URL(target, self.registration.scope);
    url.searchParams.set("via", "notificationclick");
    event.waitUntil(self.clients.openWindow(url.href));
  }
});

self.addEventListener("notificationclose", (event) => {
  channel.postMessage({ ev: "notificationclose", notification: describe(event.notification) });
});

// The pages ask the worker to replay a click through the real handler above with a constructed
// NotificationEvent. That tests the handler's branching; it does not test the browser's own
// navigation, and the page labels it that way.
self.addEventListener("message", async (event) => {
  const msg = event.data || {};
  if (msg.cmd !== "replay-click") return;
  const list = await self.registration.getNotifications({ tag: msg.tag });
  const n = list[0];
  if (!n) { channel.postMessage({ ev: "replay", error: "no notification with tag " + msg.tag }); return; }
  try {
    const synth = new NotificationEvent("notificationclick", { notification: n, action: msg.action || "" });
    replaying = true;
    try { self.dispatchEvent(synth); } finally { replaying = false; }
  } catch (e) {
    channel.postMessage({ ev: "replay", error: e.name + ": " + e.message });
  }
});
