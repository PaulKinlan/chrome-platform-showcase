// Helpers shared by the container timing pages. Every time shown is a real
// paint time from the browser. Nothing here is simulated.

export const supported = PerformanceObserver.supportedEntryTypes?.includes("container") ?? false;
const canFallBack = PerformanceObserver.supportedEntryTypes?.includes("element") ?? false;
/** False when the browser has neither API. A missing entry then proves nothing. */
export const canMeasure = supported || canFallBack;
export const UNMEASURED = "This browser cannot report paint times, so there is nothing to measure here. See the flag above.";

/** Says which source the page uses, and records it once for telemetry. */
export function announceSupport({ fallback = true, without = "so this page cannot show results here" } = {}) {
  document.getElementById("support-line").textContent = supported
    ? "This browser has container timing. The times below come from it."
    : fallback && canFallBack
    ? "This browser does not have container timing. The times below are real too, but come from Element Timing, set on every paragraph and image."
    : `This browser does not have container timing, ${without}.`;
  window.showcaseTelemetry?.support("PerformanceContainerTiming", supported ? "supported" : "flag");
  return supported;
}

const isIgnored = (el) => el.hasAttribute("containertimingignore") || el.hasAttribute("containertiming-ignore");

/**
 * Calls back with { name, start, size, root } each time a marked section paints
 * something new. Without the API, Element Timing on the leaves gives the same
 * start times for text and images, but no size.
 */
export function watch(callback) {
  const type = supported ? "container" : canFallBack ? "element" : null;
  if (!type) return () => {};
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (supported) {
        callback({ name: entry.identifier, start: entry.startTime, size: entry.size, root: entry.rootElement });
        continue;
      }
      for (let el = entry.element; el; el = el.parentElement) {
        if (el.hasAttribute("containertiming")) callback({ name: el.getAttribute("containertiming"), start: entry.startTime, size: null, root: el });
        if (isIgnored(el)) break;
      }
    }
  });
  observer.observe({ type, buffered: true });
  return () => observer.disconnect();
}

/**
 * Create an element. Text and images also get elementtiming for the fallback.
 * Pass leaf: false for large numbers of rows, which would each send an entry.
 */
export function make(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  const { containertiming, leaf = tag === "p" || tag === "img", ...rest } = props;
  if (containertiming !== undefined) el.setAttribute("containertiming", containertiming);
  if (leaf && !supported) el.setAttribute("elementtiming", "leaf");
  Object.assign(el, rest);
  el.append(...children);
  return el;
}

/** A detailed picture. Flat colours can be skipped by paint metrics. */
export function picture(width, height) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  for (let i = 0; i < 260; i++) {
    context.fillStyle = `hsl(${(i * 47) % 360} 55% ${35 + (i % 40)}%)`;
    context.fillRect(Math.random() * width, Math.random() * height, width / 8, height / 6);
  }
  return canvas.toDataURL();
}

/** Resolves once the picture can paint without waiting for a decode. */
export async function image(width, height, alt = "") {
  const el = make("img", { alt, width, height, src: picture(width, height) });
  await el.decode();
  return el;
}

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export const ms = (value) => `${Math.round(value)} ms`;

/**
 * First paints outside the window are never reported, so bring the demo into
 * view first. Scroll no further than needed, and keep the pressed button visible.
 */
export function show(el) {
  const box = el.getBoundingClientRect();
  if (box.top >= 0 && box.bottom <= innerHeight) return;
  const button = document.activeElement?.closest("button")?.getBoundingClientRect();
  const needed = box.top < 0 ? box.top : box.bottom - innerHeight;
  const allowed = button ? Math.min(needed, Math.max(0, button.top - 8)) : needed;
  scrollBy({ top: allowed, behavior: "instant" });
}

/** A row whose first cell is a header. Values may be text or elements. */
export function row(values) {
  const tr = document.createElement("tr");
  values.forEach((value, index) => {
    const cell = document.createElement(index ? "td" : "th");
    if (!index) cell.scope = "row";
    else cell.className = "mono";
    cell.append(value);
    tr.append(cell);
  });
  return tr;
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
