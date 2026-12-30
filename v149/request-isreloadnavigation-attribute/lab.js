// Helpers shared by the Request.isReloadNavigation pages.
const WORKER = new URL("./sw.js", import.meta.url).href;
const STAGE = new URL("./stage.html", import.meta.url).href;
const channel = new BroadcastChannel("reload-navigation-lab");

export const supported = "isReloadNavigation" in Request.prototype;

/** Fills #support-line and reports the result once. */
export function announceSupport() {
  const line = document.getElementById("support-line");
  if (line) {
    line.textContent = supported
      ? "This browser has Request.isReloadNavigation."
      : "This browser does not have Request.isReloadNavigation, so the worker reads undefined and falls back to request.cache.";
  }
  window.showcaseTelemetry?.support("Request.isReloadNavigation", supported ? "supported" : "unsupported");
}

/** Registers the worker for one scope and waits until it can take requests. */
export async function startWorker(scope = STAGE) {
  if (!navigator.serviceWorker) throw new Error("Service workers are not available here. They need HTTPS or localhost, and some private windows turn them off.");
  const registration = await navigator.serviceWorker.register(WORKER, { scope });
  const worker = registration.active ?? registration.waiting ?? registration.installing;
  if (worker.state !== "activated") {
    await new Promise((resolve, reject) => {
      worker.addEventListener("statechange", () => {
        if (worker.state === "activated") resolve();
        if (worker.state === "redundant") reject(new Error("The service worker could not start."));
      });
    });
  }
  return registration;
}

/** Sends a message to the worker and waits for its reply. */
export function ask(registration, message) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => resolve(event.data);
    registration.active.postMessage(message, [port2]);
  });
}

export const stageUrl = (params = {}) => `${STAGE}?${new URLSearchParams(params)}`;

/**
 * Runs one real navigation in the frame and resolves with what the worker saw:
 * the navigation request, and every other request made while the page loaded.
 */
export function navigate(frame, action, { timeout = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const seen = [];
    let navigation = null;
    let ready = false;
    const finish = (error) => {
      clearTimeout(timer);
      channel.removeEventListener("message", onMessage);
      frame.removeEventListener("load", onLoad);
      if (error) reject(error);
      else resolve({ navigation, requests: seen, timing: timingType(frame) });
    };
    const check = () => { if (navigation && ready) finish(); };
    const onMessage = ({ data }) => {
      seen.push(data);
      // The first navigation is the frame's own. Later ones are nested frames.
      if (data.mode === "navigate" && data.url.startsWith(STAGE)) navigation ??= data;
      check();
    };
    const onLoad = async () => {
      // stage.js marks the page ready after its data file has arrived.
      for (let i = 0; i < 100 && !frame.contentDocument?.documentElement.dataset.ready; i++) {
        await new Promise((next) => setTimeout(next, 20));
      }
      ready = true;
      check();
    };
    const timer = setTimeout(() => finish(new Error("The page did not finish loading in 10 seconds. Try again.")), timeout);
    channel.addEventListener("message", onMessage);
    frame.addEventListener("load", onLoad);
    action(frame.contentWindow);
  });
}

/** The page's own view of how it was loaded. */
export const timingType = (frame) => frame.contentWindow.performance.getEntriesByType("navigation")[0]?.type ?? "unknown";

/** Runs one action at a time, so results are never mixed up. */
export function oneAtATime(say) {
  let busy = false;
  return async (work) => {
    if (busy) return;
    busy = true;
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      busy = false;
    }
  };
}

export function addRow(tbody, cells, { first = false, limit = 30 } = {}) {
  tbody.querySelector("[data-empty]")?.remove();
  const tr = document.createElement("tr");
  cells.forEach((value, index) => {
    const cell = document.createElement(index === 0 ? "th" : "td");
    if (index === 0) cell.scope = "row";
    cell.textContent = String(value);
    if (value === true) cell.className = "yes";
    tr.append(cell);
  });
  if (first) tbody.prepend(tr);
  else tbody.append(tr);
  while (tbody.rows.length > limit) (first ? tbody.lastElementChild : tbody.firstElementChild).remove();
}

export const clock = (time) => new Date(time).toLocaleTimeString();
export const pathOf = (url) => { const { pathname, search } = new URL(url); return pathname.split("/").at(-1) + search || "./"; };

/** Shows the marked part of the real worker file, so the snippet cannot go stale. */
export async function showWorkerSource() {
  const target = document.getElementById("worker-source");
  if (!target) return;
  const source = await (await fetch(WORKER)).text();
  target.textContent = source.split("// --- demo ---\n")[1]?.split("// --- /demo ---")[0].trim() ?? source;
}

/**
 * Back and forward for the frame alone. Chrome can list entries that belong to a
 * frame on the page you came from, so canGoBack may be true on the first page.
 * Going back from there moves the outer page. Remember where this frame started.
 */
export function frameHistory(frame) {
  let first = 0;
  return {
    start() {
      first = frame.contentWindow.navigation?.currentEntry.index ?? 0;
    },
    state() {
      const navigation = frame.contentWindow.navigation;
      return {
        canGoBack: Boolean(navigation?.canGoBack && navigation.currentEntry.index > first),
        canGoForward: Boolean(navigation?.canGoForward),
      };
    },
  };
}
