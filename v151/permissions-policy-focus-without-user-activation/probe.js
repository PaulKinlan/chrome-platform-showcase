// Shared by the concepts in this folder: load ../probe-frame.html with a given
// policy, ask it to call focus(), and return what the frame saw.
//
// sandbox="allow-scripts" gives the frame an opaque origin, so it stands in for
// a third-party embed: clicks and keystrokes in this page do not give it user
// activation. A same-origin frame would inherit them, and focus() would succeed
// however strict the policy is.
let probeCount = 0;

function nextMessage(channel, type, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      removeEventListener("message", onMessage);
      reject(new Error(`no "${type}" message from the probe frame`));
    }, timeout);
    function onMessage({ data }) {
      if (data?.channel !== channel || data.type !== type) return;
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      resolve(data);
    }
    addEventListener("message", onMessage);
  });
}

globalThis.probeFocus = async function probeFocus({
  allow = null,
  sandbox = true,
  host,
  startFrom,
  beforeFocus,
  base = "../probe-frame.html",
}) {
  const channel = `probe-${++probeCount}`;
  const frame = document.createElement("iframe");
  frame.title = "Focus probe";
  if (sandbox) frame.sandbox = "allow-scripts";
  // The policy is fixed when the frame navigates, so set allow before src.
  if (allow !== null) frame.allow = allow;
  frame.src = `${base}?channel=${channel}&label=${sandbox ? "sandboxed" : "same-origin"}`;
  const ready = nextMessage(channel, "focus-policy-ready");
  host.replaceChildren(frame);
  await ready;
  startFrom?.focus({ preventScroll: true });
  beforeFocus?.(frame);
  const result = nextMessage(channel, "focus-policy-result");
  frame.contentWindow.postMessage({ type: "focus-now", action: "probe" }, "*");
  const data = await result;
  startFrom?.focus({ preventScroll: true });
  return data;
};
