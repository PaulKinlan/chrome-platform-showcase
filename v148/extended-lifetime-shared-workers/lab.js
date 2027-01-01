// Helpers shared by the extended lifetime shared worker pages.
export const WORKER = new URL("./worker.js", import.meta.url).href;
const CLIENT = new URL("./client.html", import.meta.url).href;
export const ECHO = new URL("/v151/resource-timing-add-spec-compliant-service-worker-router-timing-fields/delayed-echo", location.href).href;

/** Chrome ends an extended worker this long after its last client leaves (measured, see Findings). */
export const GRACE_MS = 5 * 60 * 1000;

export const hasSharedWorker = typeof SharedWorker === "function";

/**
 * Does the constructor read the option? The address is invalid, so the call
 * throws after it has read the options and no worker is started.
 */
export function readsExtendedLifetime() {
  let read = false;
  if (!hasSharedWorker) return false;
  try {
    new SharedWorker("http://[", { get extendedLifetime() { read = true; return true; } });
  } catch { /* expected: the address is invalid */ }
  return read;
}

export function announceSupport() {
  const supported = readsExtendedLifetime();
  document.getElementById("support-line").textContent = !hasSharedWorker
    ? "This browser has no SharedWorker here, so the controls are off."
    : supported
    ? "This browser reads the extendedLifetime option."
    : "This browser has SharedWorker but ignores extendedLifetime. Both kinds of worker will stop when the last page leaves.";
  window.showcaseTelemetry?.support("SharedWorkerOptions.extendedLifetime", supported ? "supported" : "unsupported");
  if (!hasSharedWorker) document.querySelectorAll(".stage button").forEach((button) => { button.disabled = true; });
  return supported;
}

/** Hears every worker in this folder without being a client of any. */
export function watch(name, listener) {
  const channel = new BroadcastChannel("extended-lifetime-lab");
  channel.addEventListener("message", ({ data }) => {
    if (data.name === name) listener(data);
  });
  return () => channel.close();
}

/**
 * Connects to a worker from a framed page. A worker's clients are pages, not
 * ports, so removing the frame is what disconnects it.
 */
export async function openClient(name, extendedLifetime, { onMessage, onError } = {}) {
  const frame = document.createElement("iframe");
  frame.className = "client";
  frame.title = "Client of the shared worker";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.src = CLIENT;
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  document.body.append(frame);
  await loaded;
  const options = { name };
  if (extendedLifetime !== undefined) options.extendedLifetime = extendedLifetime;
  const worker = new frame.contentWindow.SharedWorker(WORKER, options);
  const client = {
    port: worker.port,
    send: (message) => worker.port.postMessage(message),
    leave: () => frame.remove(),
  };
  client.outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ type: "timeout" }), 5000);
    const settle = (result) => { clearTimeout(timer); resolve(result); };
    worker.addEventListener("error", (event) => {
      event.preventDefault();
      onError?.(event);
      settle({ type: "error", event });
    });
    worker.port.onmessage = ({ data }) => {
      onMessage?.(data);
      settle({ type: "connected", hello: data });
    };
  });
  if (client.outcome.type !== "connected") {
    client.leave();
    const error = new Error(client.outcome.type === "error"
      ? "The browser fired an error event instead of connecting."
      : "The worker did not answer in 5 seconds. Try again.");
    error.outcome = client.outcome;
    throw error;
  }
  return client;
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Repeats a page update, but only while somebody can see the page. */
export function everyWhileVisible(ms, update) {
  let timer;
  const sync = () => {
    clearInterval(timer);
    if (document.hidden) return;
    update();
    timer = setInterval(update, ms);
  };
  document.addEventListener("visibilitychange", sync);
  addEventListener("pagehide", () => clearInterval(timer));
  addEventListener("pageshow", (event) => { if (event.persisted) sync(); });
  sync();
}

export async function until(test, ms = 5000) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (await test()) return true;
    await wait(50);
  }
  return false;
}

export const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
export const minutes = (ms) => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export function addLog(list, text) {
  list.querySelector("[data-empty]")?.remove();
  const item = document.createElement("li");
  const time = document.createElement("time");
  time.textContent = new Date().toLocaleTimeString();
  item.append(time, ` ${text}`);
  list.prepend(item);
  while (list.children.length > 40) list.lastElementChild.remove();
}

/** Turns off a page's controls while one action runs, and shows any failure. */
export function control(button, say, work) {
  button.addEventListener("click", async () => {
    if (button.getAttribute("aria-disabled") === "true") return;
    button.setAttribute("aria-disabled", "true");
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      if (!button.hasAttribute("data-off")) button.removeAttribute("aria-disabled");
    }
  });
}

/**
 * Switches controls off without the disabled attribute. The browser drops
 * keyboard focus from a disabled button, so the reader would lose their place.
 */
export function setOff(off, ...controls) {
  for (const control of controls) {
    control.disabled = false;
    control.toggleAttribute("data-off", off); // control() leaves these alone
    if (off) control.setAttribute("aria-disabled", "true");
    else control.removeAttribute("aria-disabled");
  }
}
addEventListener("click", (event) => {
  if (!event.target.closest?.('[aria-disabled="true"]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);
