// Helpers shared by the lazy media pages. All media files are real and small:
// a 4 second video of 104 kB and a 4 second tone of 10 kB.
export { ms, row, setOff, wait } from "/v148/container-timing/lab.js";

export const supported = "loading" in HTMLVideoElement.prototype && "loading" in HTMLAudioElement.prototype;
export const KB = { video: 104, audio: 10 };
export const media = new URL("./media/", import.meta.url).href;

export function announceSupport() {
  document.getElementById("support-line").textContent = supported
    ? "This browser supports lazy video and audio."
    : "This browser ignores the attribute on video and audio, so everything loads at once.";
  window.showcaseTelemetry?.support("HTMLMediaElement.loading", supported ? "supported" : "unsupported");
  return supported;
}

let files = 0;
/** A new address each time, so that the browser cannot use its cache. */
export const file = (kind) => `${media}${kind === "video" ? "clip.webm" : "tone.ogg"}?copy=${Date.now()}-${++files}`;

/**
 * Makes a video or audio element and notes when it asks for its file.
 * The loadstart event is the signal: a lazy element does not send it while it waits.
 */
export function player(kind, { lazy = true, controls = true, preload = "metadata", label = kind, src = file(kind), poster } = {}) {
  const el = document.createElement(kind);
  if (lazy) el.setAttribute("loading", "lazy");
  el.preload = preload;
  el.controls = controls;
  el.muted = true;
  el.playsInline = true;
  el.setAttribute("aria-label", label);
  if (poster) el.poster = poster;
  el.addEventListener("loadstart", () => (el.startedAt ??= performance.now()));
  if (src) el.src = src;
  return el;
}

/** How far an element is below the visible part of its scrolling box, in pixels. */
export const distance = (el, box) => Math.round(el.getBoundingClientRect().top - box.getBoundingClientRect().bottom);

/** Stops the download and frees the decoder before an element is dropped. */
export function clear(box) {
  for (const el of box.querySelectorAll("video, audio")) {
    el.pause();
    el.removeAttribute("src");
    el.load();
  }
  box.replaceChildren();
}
