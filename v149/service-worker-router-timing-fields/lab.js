// Helpers shared by the static router timing pages.
const STAGE = new URL("./stage.html", import.meta.url).href;
export const ECHO = new URL("/v151/resource-timing-add-spec-compliant-service-worker-router-timing-fields/delayed-echo", location.href).href;
export const CACHE = "router-timing-lab";

export const supported = "workerMatchedRouterSource" in PerformanceResourceTiming.prototype;
export const FIELDS = ["workerMatchedRouterSource", "workerFinalRouterSource", "workerRouterEvaluationStart", "workerCacheLookupStart", "workerStart", "fetchStart", "requestStart", "responseStart", "responseEnd", "transferSize", "deliveryType"];

export function announceSupport() {
  document.getElementById("support-line").textContent = supported
    ? "This browser has workerMatchedRouterSource and workerFinalRouterSource."
    : "This browser does not have workerMatchedRouterSource, so those columns will say undefined.";
  window.showcaseTelemetry?.support("PerformanceResourceTiming.workerMatchedRouterSource", supported ? "supported" : "unsupported");
}

/**
 * A rule that sends one test route to one source. The pathname has to be "/*":
 * a bare "*" is resolved against the worker's folder and misses other paths.
 */
export const route = (name, source) => ({ condition: { urlPattern: { pathname: "/*", search: `*route=${name}*` } }, source });

/** An address that only the matching rule catches. */
export function address(name, { delay = 60, handler } = {}) {
  const params = new URLSearchParams({ route: name, label: name, delay });
  if (handler !== undefined) params.set("handler", handler);
  params.set("n", crypto.randomUUID().slice(0, 8));
  return `${ECHO}?${params}`;
}

/**
 * Installs a worker with these rules for one framed page and loads that page
 * under it. Each page of the demo has its own scope, so they do not collide.
 */
export async function install(frame, rules, scopeName) {
  if (!navigator.serviceWorker) throw new Error("Service workers are not available here. They need HTTPS or localhost, and some private windows turn them off.");
  const scope = `${STAGE}?${scopeName}`;
  const script = new URL("./sw.js", import.meta.url);
  script.searchParams.set("rules", JSON.stringify(rules));
  const registration = await navigator.serviceWorker.register(script, { scope });
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (worker.state !== "activated") {
    await new Promise((resolve, reject) => {
      worker.addEventListener("statechange", () => {
        if (worker.state === "activated") resolve();
        if (worker.state === "redundant") reject(new Error("The service worker could not be installed."));
      });
    });
  }
  const error = await new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(data);
    worker.postMessage("install-error", [port2]);
  });
  await load(frame, scope);
  if (!frame.contentWindow.navigator.serviceWorker.controller) throw new Error("The service worker is not controlling the framed page. Reload and try again.");
  if (error && error !== "Error: no addRoutes") throw Object.assign(new Error(error), { rejected: true });
  if (error) throw new Error("This browser's service workers have no addRoutes(), so there are no rules to measure.");
  return registration;
}

export async function load(frame, url) {
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.src = url;
  await loaded;
}

/** Makes one request from the framed page and returns the browser's own timing entry. */
export async function measure(frame, url, init) {
  const page = frame.contentWindow;
  const response = await page.fetch(url, init);
  await response.arrayBuffer(); // an unread body never gets an entry
  let entry;
  for (let i = 0; i < 100 && !entry; i++) {
    entry = page.performance.getEntriesByName(url, "resource").at(-1);
    if (!entry) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!entry) throw new Error("The browser did not record a timing entry for this request.");
  return { entry, handler: response.headers.get("x-answered-by") !== null, status: response.status };
}

export async function store(url) {
  const cache = await caches.open(CACHE);
  await cache.put(url, new Response("stored copy", { headers: { "content-type": "text/plain" } }));
}
export const emptyCache = () => caches.delete(CACHE);

export const show = (value) => value === undefined ? "undefined" : value === "" ? '""' : String(value);
export const ms = (value) => value === undefined ? "undefined" : value === 0 ? "0" : `${value.toFixed(1)}`;
export const since = (entry, field) => entry[field] ? `${(entry[field] - entry.startTime).toFixed(1)} ms` : show(entry[field]);

export function addRow(tbody, cells, { differs = false } = {}) {
  tbody.querySelector("[data-empty]")?.remove();
  const tr = document.createElement("tr");
  cells.forEach((value, index) => {
    const cell = document.createElement(index === 0 ? "th" : "td");
    if (index === 0) cell.scope = "row";
    cell.textContent = String(value);
    if (differs && index === 2) cell.className = "differs";
    tr.append(cell);
  });
  tbody.append(tr);
}

/** Runs one action at a time and shows any failure. */
export function control(button, say, work) {
  button.addEventListener("click", async () => {
    if (button.getAttribute("aria-disabled") === "true") return;
    button.setAttribute("aria-disabled", "true");
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      button.removeAttribute("aria-disabled");
    }
  });
}
