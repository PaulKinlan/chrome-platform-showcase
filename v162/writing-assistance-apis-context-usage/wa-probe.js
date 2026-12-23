// Shared exact-surface probe for the v162 "Writing Assistance APIs Context Usage" pages (classic script, defines
// window.waContext).
//
// The change (crbug.com/570825213, CL 9001175, in review on 2026-12-19) adds three members to Summarizer, Writer
// and Rewriter, matching LanguageModel:
//   readonly attribute double contextUsage;                 // tokens used at create() by sharedContext etc.
//   readonly attribute unrestricted double contextWindow;   // same number as inputQuota
//   Promise<double> measureContextUsage(input, options);    // per-call tokens, EXCLUDING contextUsage
// behind the runtime flag AIWritingAssistanceContextUsage (chrome://flags/#writing-assistance-context-usage).
// inputQuota and measureInputUsage() stay; measureInputUsage() counts the call INCLUDING the creation overhead.
//
// The probe reads the members off each interface prototype (the exact IDL attributes, not a generic "AI exists"
// check) and asks availability(). It never creates a session or starts a model download by itself, and never
// reads the user agent string.
(function () {
  const WA = ["Summarizer", "Writer", "Rewriter"];
  const ALIGNED = ["contextUsage", "contextWindow", "measureContextUsage"];
  const LEGACY = ["inputQuota", "measureInputUsage"];

  function surface(name) {
    const C = self[name];
    if (typeof C !== "function" || !C.prototype) return { name, present: false, aligned: [], legacy: [] };
    return {
      name, present: true,
      aligned: ALIGNED.filter((m) => m in C.prototype),
      legacy: LEGACY.filter((m) => m in C.prototype),
    };
  }

  function surfaces() {
    return [...WA, "LanguageModel"].map(surface);
  }

  function model() {
    const wa = WA.map(surface).filter((s) => s.present);
    if (!wa.length) return "absent";
    if (wa.every((s) => s.aligned.length === 3)) return "aligned";
    if (wa.some((s) => s.aligned.length)) return "partial";
    return "legacy-only";
  }

  async function availability(name, options) {
    const C = self[name];
    if (typeof C?.availability !== "function") return "absent";
    try { return await C.availability(options || {}); } catch (e) { return "error: " + e.name; }
  }

  // Create a session only from a user action. A model that still has to be downloaded is downloaded only when the
  // caller passes allowDownload (a separate, labelled button), with progress reported through monitor.
  async function create(name, options, { allowDownload = false, onProgress, signal } = {}) {
    const state = await availability(name, options);
    if (state === "absent" || state === "unavailable" || state.startsWith("error")) return { state };
    if ((state === "downloadable" || state === "downloading") && !allowDownload) return { state, needsDownload: true };
    const session = await self[name].create(Object.assign({}, options, {
      signal,
      monitor(m) { m.addEventListener("downloadprogress", (e) => onProgress?.(e.loaded)); },
    }));
    return { state, session };
  }

  // One budget view over both shapes. Aligned: the three new members. Legacy: inputQuota and measureInputUsage(),
  // where the creation overhead is unknown and the per-call figure already includes it.
  function budget(session) {
    if ("contextWindow" in session && "measureContextUsage" in session) {
      return {
        shape: "aligned",
        contextWindow: session.contextWindow,
        contextUsage: session.contextUsage,
        measure: (input, opts) => session.measureContextUsage(input, opts),
        measureTotal: typeof session.measureInputUsage === "function" ? (input, opts) => session.measureInputUsage(input, opts) : null,
      };
    }
    return {
      shape: "legacy",
      contextWindow: session.inputQuota,
      contextUsage: null,
      measure: null,
      measureTotal: (input, opts) => session.measureInputUsage(input, opts),
    };
  }

  const result = { model: model(), surfaces: surfaces() };
  const TEXT = {
    aligned: "Summarizer, Writer and Rewriter expose contextUsage, contextWindow and measureContextUsage() here.",
    partial: "Some Writing Assistance interfaces expose the new members and some do not.",
    "legacy-only": "The Writing Assistance interfaces here have only inputQuota and measureInputUsage(): the change is not in this build or its flag is off.",
    absent: "No Writing Assistance interfaces here (Summarizer, Writer and Rewriter are all missing).",
  };

  function renderBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.model === "aligned" ? "supported" : result.model === "absent" ? "missing" : "partial";
    line.textContent = "Probe: " + result.surfaces.map((s) => s.name + (s.present ? " [" + [...s.aligned, ...s.legacy].join(", ") + "]" : " absent")).join("; ") + ". " + TEXT[result.model];
  }

  window.addEventListener("load", () => {
    window.showcaseTelemetry?.support?.("Summarizer.contextUsage", result.model === "aligned" ? "supported" : result.model === "absent" ? "unsupported" : "flag", { model: result.model });
  }, { once: true });

  window.waContext = { WA, ALIGNED, LEGACY, surface, surfaces, availability, create, budget, result, TEXT, renderBanner };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderBanner);
  else renderBanner();
})();
