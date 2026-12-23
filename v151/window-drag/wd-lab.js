// Shared by the v151 window-drag pages: what this browser parses, which window it runs in, and what an element computes to.
(() => {
  "use strict";
  // window-drag takes none | move. The older app-region takes drag | no-drag and is reported on its own.
  const support = {
    modern: CSS.supports("window-drag", "move") && CSS.supports("window-drag", "none"),
    legacy: CSS.supports("app-region", "drag") || CSS.supports("-webkit-app-region", "drag"),
  };
  const MODES = ["window-controls-overlay", "standalone", "minimal-ui", "fullscreen"];
  const windowState = () => ({
    mode: MODES.find((m) => matchMedia("(display-mode: " + m + ")").matches) ?? "browser",
    overlay: Boolean(navigator.windowControlsOverlay?.visible),
  });
  const read = (el) => getComputedStyle(el).getPropertyValue("window-drag") || "not supported";

  function describe() {
    const { mode, overlay } = windowState();
    const property = support.modern ? "This browser parses window-drag." : support.legacy ? "This browser parses only the older app-region." : "This browser parses neither window-drag nor app-region.";
    if (overlay) return property + " The title bar is hidden (Window Controls Overlay), so drag areas are live in this window.";
    if (mode === "browser") return property + " This is a browser tab, so drag areas do nothing here and every click lands.";
    return property + " This is an app window (" + mode + ") with its normal title bar, so Chrome ignores drag areas until you hide the title bar.";
  }
  function paint() {
    const text = describe();
    for (const el of document.querySelectorAll("[data-wd-live]")) if (el.textContent !== text) el.textContent = text;
    document.dispatchEvent(new CustomEvent("wd-state"));
  }
  function start() {
    paint();
    window.showcaseTelemetry?.support("window-drag: move", support.modern ? "supported" : "unsupported", { legacy: support.legacy });
    navigator.windowControlsOverlay?.addEventListener("geometrychange", paint);
    for (const m of MODES) matchMedia("(display-mode: " + m + ")").addEventListener("change", paint);
  }
  window.wdLab = { support, windowState, read, describe };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
