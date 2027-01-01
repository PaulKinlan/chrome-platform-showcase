// Helpers shared by the style and layout duration pages. Every number shown
// comes from a real long-animation-frame entry. Nothing here is simulated.

const frameFields = globalThis.PerformanceLongAnimationFrameTiming?.prototype;
const scriptFields = globalThis.PerformanceScriptTiming?.prototype;

/** The browser reports long frames at all. */
export const hasFrames = globalThis.PerformanceObserver?.supportedEntryTypes?.includes("long-animation-frame") ?? false;
/** All four fields of this feature are there. */
export const hasSplit = Boolean(
  frameFields && "styleDuration" in frameFields && "layoutDuration" in frameFields &&
    scriptFields && "forcedStyleDuration" in scriptFields && "forcedLayoutDuration" in scriptFields,
);

const NO_SPLIT = "This browser reports long frames, but not their style and layout times.";
const NO_FRAMES = "This browser does not report long frames, so this page cannot measure anything here.";

export function announceSupport() {
  document.getElementById("support-line").textContent = hasSplit
    ? "This browser reports style and layout time separately."
    : hasFrames
    ? `${NO_SPLIT} See the flag above.`
    : NO_FRAMES;
  window.showcaseTelemetry?.support(
    "PerformanceLongAnimationFrameTiming.styleDuration",
    hasSplit ? "supported" : hasFrames ? "flag" : "unsupported",
  );
  return hasSplit;
}

const sum = (scripts, field) => scripts.reduce((total, script) => total + (script[field] ?? 0), 0);

/** Splits one entry into parts that do not overlap. */
export function split(entry) {
  const scripts = [...entry.scripts];
  const forcedStyle = sum(scripts, "forcedStyleDuration");
  const forcedLayout = sum(scripts, "forcedLayoutDuration");
  const script = Math.max(0, sum(scripts, "duration") - sum(scripts, "forcedStyleAndLayoutDuration"));
  const style = entry.styleDuration ?? 0;
  const layout = entry.layoutDuration ?? 0;
  const rest = Math.max(0, entry.duration - script - forcedStyle - forcedLayout - style - layout);
  return { total: entry.duration, script, forcedStyle, forcedLayout, style, layout, rest, scripts, entry };
}

export const wait = (time) => new Promise((done) => setTimeout(done, time));
export const nextFrame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
export const ms = (value) => `${value < 10 ? value.toFixed(1) : Math.round(value)}\u00a0ms`;

/**
 * Runs work in its own task and resolves with the longest frame it caused,
 * or null when the browser reported none. Frames under 50 ms are never reported.
 */
export async function measure(work) {
  const entries = [];
  const observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
  if (hasFrames) observer.observe({ type: "long-animation-frame" });
  // Let the page settle, so earlier work is not counted.
  await wait(120);
  const started = performance.now();
  await new Promise((done) =>
    setTimeout(async () => {
      await work();
      done();
    }, 0)
  );
  await nextFrame();
  await wait(120);
  entries.push(...observer.takeRecords());
  observer.disconnect();
  const mine = entries.filter((entry) => entry.startTime + entry.duration > started);
  mine.sort((a, b) => b.duration - a.duration);
  return mine.length ? split(mine[0]) : null;
}

/** What to say when measure() gave null. */
export const noFrame = () =>
  hasFrames ? "No long frame was reported. This device finished the work in under 50 ms. Choose more elements." : NO_FRAMES;

/** Fills a box with rows of small cells, and waits until they are painted. */
export async function fill(box, count, build) {
  const cells = Array.from({ length: count }, (_, index) => {
    const cell = document.createElement("span");
    cell.className = "cell";
    cell.textContent = index % 10;
    return build?.(cell, index) ?? cell;
  });
  box.replaceChildren(...cells);
  await nextFrame();
  await wait(50);
  return cells;
}

const PARTS = [
  ["script", "Script"],
  ["forcedStyle", "Forced style"],
  ["forcedLayout", "Forced layout"],
  ["style", "Style"],
  ["layout", "Layout"],
  ["rest", "Paint and the rest"],
];

/** A bar for the eye. The same numbers are always in the table as text. */
export function bar(frame, scale = frame.total) {
  const track = document.createElement("span");
  track.className = "split";
  track.setAttribute("aria-hidden", "true");
  for (const [key] of PARTS) {
    const part = document.createElement("i");
    part.className = key;
    part.style.inlineSize = `${(frame[key] / scale) * 100}%`;
    track.append(part);
  }
  return track;
}

/** Writes the colour key into every element with data-key. */
for (const list of document.querySelectorAll("[data-key]")) {
  for (const [key, label] of PARTS) {
    const item = document.createElement("li");
    const swatch = document.createElement("i");
    swatch.className = key;
    item.append(swatch, label);
    list.append(item);
  }
}

/** Without the four fields, a 0 would be a lie. */
export const part = (frame, key) => (hasSplit ? ms(frame[key]) : "not available");

/** A row whose first cell is a header. Values may be text or elements. */
export function row(values) {
  const tr = document.createElement("tr");
  values.forEach((value, index) => {
    const cell = document.createElement(index ? "td" : "th");
    if (!index) cell.scope = "row";
    cell.append(value);
    tr.append(cell);
  });
  return tr;
}

/** Puts the newest row first and removes the "nothing yet" row. */
export function addRow(body, values) {
  if (!body.querySelector("th")) body.replaceChildren();
  body.prepend(row(values));
}

/**
 * Switches controls off without the disabled attribute. The browser drops
 * keyboard focus from a disabled button, so the reader would lose their place.
 */
export function setOff(off, ...controls) {
  for (const control of controls) {
    if (off) control.setAttribute("aria-disabled", "true");
    else control.removeAttribute("aria-disabled");
  }
}
addEventListener("click", (event) => {
  if (!event.target.closest?.('[aria-disabled="true"]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
