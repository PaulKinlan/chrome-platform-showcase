// Helpers shared by the delayed clipboard rendering pages.

/**
 * Does ClipboardItem accept a callback, as the explainer proposes?
 *
 * A browser without the feature converts a function to a string, so the
 * function's own toString() runs. A browser with it calls the function.
 * Nothing is written to the clipboard and no permission is needed.
 */
export async function probeCallbackValues() {
  if (typeof ClipboardItem !== "function") return "no-clipboard";
  let called = false;
  let stringified = false;
  const make = () => {
    called = true;
    return "made on demand";
  };
  make.toString = () => {
    stringified = true;
    return "";
  };
  try {
    const item = new ClipboardItem({ "text/plain": make });
    await item.getType("text/plain");
  } catch {
    // A browser may reject the function outright. That is also "no".
  }
  if (stringified) return "stringified";
  return called ? "supported" : "rejected";
}

const MESSAGES = {
  "supported": "This browser called the test function, so callback values work here.",
  "stringified": "This browser turned the test function into text instead of calling it, so callback values do not work here.",
  "rejected": "This browser neither called nor stringified the test function, so callback values do not work here.",
  "no-clipboard": "ClipboardItem is missing. The async clipboard needs a secure page (HTTPS or localhost).",
};

/** Runs the probe, fills #support-line and reports the result once. */
export async function announceSupport() {
  const state = await probeCallbackValues();
  const line = document.getElementById("support-line");
  if (line) line.textContent = MESSAGES[state];
  window.showcaseTelemetry?.support(
    "ClipboardItem callback values",
    state === "supported" ? "supported" : "unsupported",
    { probe: state },
  );
  return state;
}

/** Reads every representation on the clipboard as { type: Blob }. */
export async function readAll() {
  const found = {};
  for (const item of await navigator.clipboard.read()) {
    for (const type of item.types) found[type] = await item.getType(type);
  }
  return found;
}

export function explain(error) {
  if (error?.name === "NotAllowedError" && !/not supported on write/.test(error.message)) {
    return "The browser refused clipboard access. Allow it for this site, keep this tab in front, and try again.";
  }
  return `${error?.name ?? "Error"}: ${error?.message ?? error}`;
}

/** A timestamped log. The page's role="status" element carries the summary. */
export function makeLog(list) {
  const start = performance.now();
  return (text) => {
    const li = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = `+${((performance.now() - start) / 1000).toFixed(2)}s`;
    li.append(time, text);
    list.append(li);
    list.scrollTop = list.scrollHeight;
  };
}

export const short = (text, max = 90) => text.length > max ? `${text.slice(0, max)}…` : text;
