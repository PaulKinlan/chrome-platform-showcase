// Shared by the LanguageDetector pages: check first, explain the state, create once, report download progress.
const zhDetector = (() => {
  const OPTIONS = { expectedInputLanguages: ["zh-Hant", "zh-Hans"] };
  const exists = typeof LanguageDetector !== "undefined" && typeof LanguageDetector.create === "function";
  const MEANING = {
    missing: "This browser has no LanguageDetector.",
    unavailable: "This browser has LanguageDetector, but no detection model it can use. The device or browser may not support the model, an administrator may have turned it off, or there may be too little disk space.",
    downloadable: "Ready to use after a one-time model download. It starts when you press the button.",
    downloading: "The model is downloading now. Press the button to wait for it.",
    available: "The model is on this device and ready.",
  };
  let detector = null;

  async function state() {
    if (!exists) return "missing";
    try { return await LanguageDetector.availability(OPTIONS); }
    catch (error) { return error.name + ": " + error.message; }
  }

  async function describe(element) {
    const now = await state();
    element.textContent = MEANING[now] ?? "Availability check returned " + now + ".";
    element.dataset.state = now;
    window.showcaseTelemetry?.support("LanguageDetector zh-Hant/zh-Hans", now === "missing" || now === "unavailable" ? "unsupported" : now in MEANING ? "supported" : "error", now);
    return now;
  }

  // Resolves to a detector, or throws an Error whose message can be shown as it is.
  async function get(onProgress) {
    if (detector) return detector;
    const now = await state();
    if (now === "missing" || now === "unavailable") throw new Error(MEANING[now]);
    try {
      detector = await LanguageDetector.create({
        ...OPTIONS,
        monitor(m) { m.addEventListener("downloadprogress", (e) => onProgress?.(Math.round(e.loaded * 100))); },
      });
      return detector;
    } catch (error) {
      throw new Error("The detector could not start. " + error.name + ": " + error.message);
    }
  }
  return { exists, state, describe, get };
})();
