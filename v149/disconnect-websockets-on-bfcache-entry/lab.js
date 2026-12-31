// Helpers shared by the back/forward cache and WebSocket pages.
const FOLDER = new URL("./", import.meta.url);
const KEY = `bfcache-trip:${location.pathname}`;

/** Address of this site's echo socket. `every` sets how often it sends a heartbeat. */
export function socketUrl(every = 3000) {
  const url = new URL(`ws?every=${every}`, FOLDER);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

export const holdUrl = (ms) => new URL(`hold?ms=${ms}`, FOLDER).href;

export const opened = (socket) =>
  new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("close", () => reject(new Error("The socket closed before it opened.")), { once: true });
  });

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const STATES = ["CONNECTING", "OPEN", "CLOSING", "CLOSED"];

const read = () => {
  const text = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return text ? JSON.parse(text) : null;
};

/**
 * Really leaves this page. away.html waits, then calls history.back().
 * `note` is kept in sessionStorage, so it is there even if the page has to load again.
 */
export function leaveAndReturn(ms = 1500, note = null) {
  sessionStorage.setItem(KEY, JSON.stringify({ leftAt: Date.now(), note }));
  location.href = new URL(`away.html?ms=${ms}`, FOLDER).href;
}

/**
 * Calls back after a round trip. `restored` is true when the page came out of the
 * back/forward cache. Otherwise the page was loaded again and `reasons` says why.
 */
export function onReturn(callback) {
  const finish = (restored) => {
    const trip = read();
    if (!trip) return;
    const backAt = Number(sessionStorage.getItem("bfcache-back-at")) || null;
    const result = {
      restored,
      reasons: restored ? [] : reasons(),
      awayMs: Date.now() - trip.leftAt,
      returnMs: backAt && Date.now() - backAt,
      note: trip.note,
    };
    if (!restored) reportSupport(result);
    callback(result);
  };
  addEventListener("pageshow", (event) => {
    if (event.persisted) finish(true);
  });
  if (performance.getEntriesByType("navigation")[0]?.type === "back_forward") finish(false);
  else sessionStorage.removeItem(KEY);
}

/** Every reason the browser gives for not using the cache, including those from frames. */
export function reasons() {
  const found = new Set();
  const walk = (node) => {
    if (!node) return;
    for (const item of node.reasons ?? []) found.add(item.reason);
    for (const child of node.children ?? []) walk(child);
  };
  walk(performance.getEntriesByType("navigation")[0]?.notRestoredReasons);
  return [...found];
}

export const why = (list) => list.length ? list.join(", ") : "no reason given";

let reported = false;
/** Only a trip with an open socket can show support, so report it from there. */
export function reportSupport(trip) {
  if (reported || (!trip.restored && !trip.reasons.includes("websocket"))) return;
  reported = true;
  window.showcaseTelemetry?.support("WebSocket back/forward cache", trip.restored ? "supported" : "unsupported");
  const line = document.getElementById("support-line");
  if (line) {
    line.textContent = trip.restored
      ? "This browser cached the page with a socket open."
      : "This browser kept the page out of the cache because of the open socket.";
  }
}

export function addRow(body, cells, { first = false } = {}) {
  body.querySelector("[data-empty]")?.remove();
  const row = document.createElement("tr");
  cells.forEach((value, index) => {
    const cell = document.createElement(index ? "td" : "th");
    if (!index) cell.scope = "row";
    cell.textContent = String(value);
    row.append(cell);
  });
  body[first ? "prepend" : "append"](row);
  return row;
}

/**
 * Switches controls off without the disabled attribute. The browser drops
 * keyboard focus from a disabled button, so the reader would lose their place.
 */
export function setOff(off, ...controls) {
  for (const control of controls) {
    control.disabled = false;
    if (off) control.setAttribute("aria-disabled", "true");
    else control.removeAttribute("aria-disabled");
  }
}
addEventListener("click", (event) => {
  if (!event.target.closest?.('[aria-disabled="true"]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
