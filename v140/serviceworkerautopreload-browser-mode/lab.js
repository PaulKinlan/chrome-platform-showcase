// Helpers shared by the auto preload pages. Every number comes from a real
// page load through a real service worker. Nothing here is simulated.
export { row, setOff, wait } from "/v148/container-timing/lab.js";
import { setOff } from "/v148/container-timing/lab.js";

const KEY = "auto-preload-plan";
const IDLE_SECONDS = 34;
const base = new URL("./", import.meta.url).href;
const $ = (id) => document.getElementById(id);

export const supported = "serviceWorker" in navigator;
export const ms = (value) => value == null ? "–" : `${Math.round(value)} ms`;
export const readPlan = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
};
const save = (plan) => sessionStorage.setItem(KEY, JSON.stringify(plan));

/**
 * True when the browser asked the server for the page before the worker could.
 * A page passed through fetch(event.request) shows up as a cache delivery,
 * because the handler gets the response that was already on its way. The
 * address is new in every test, so it can't come from the HTTP cache.
 */
export function wentEarly(result) {
  if (result.readyAt == null) return null;
  if (result.step.handler === "cache") return null;
  if (result.transferSize === 0 && result.deliveryType === "cache") return true;
  return result.requestStart > 0 && result.requestStart < result.readyAt;
}

const scopeOf = (step) => `${base}target.html?copy=${step.copy}`;

export async function register(step) {
  const script = `${base}worker.js?handler=${step.handler}&boot=${step.boot ?? 400}`;
  const registration = await navigator.serviceWorker.register(script, { scope: scopeOf(step) });
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (worker.state === "activated") return;
  await new Promise((resolve, reject) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve();
      if (worker.state === "redundant") reject(new Error("The worker could not be installed."));
    });
  });
}

async function cleanUp(steps) {
  for (const step of steps) {
    const registration = await navigator.serviceWorker.getRegistration(scopeOf(step));
    if (registration?.scope === scopeOf(step)) await registration.unregister();
    await caches.delete(`auto-preload ${scopeOf(step)}`);
  }
}

const addressOf = (step) => `${scopeOf(step)}&load=${crypto.randomUUID()}`;

/** Called by the test page. Keeps the result and goes to the next address. */
export function finishStep(result) {
  const plan = readPlan();
  plan.results.push({ ...result, step: plan.steps[plan.results.length] });
  save(plan);
  const next = plan.steps[plan.results.length];
  location.replace(next ? addressOf(next) : plan.home);
}

/**
 * Connects the Run and Cancel buttons. steps() gives the page loads to test:
 *   { handler, boot, label, warm, framed }
 * A cold step needs a worker that has stopped, and a page can't stop one. So
 * the workers are started, and the page waits until the browser has stopped
 * them. Then this tab visits each address and comes back with the results.
 */
export function tests({ steps, show, done }) {
  const run = $("run");
  const cancel = $("cancel");
  const status = $("result");
  let stop = null;

  const plan = readPlan();
  if (plan?.home === location.pathname) {
    sessionStorage.removeItem(KEY);
    if (plan.results.length === plan.steps.length) {
      plan.results.forEach(show);
      done(plan.results);
      const early = plan.results.map(wentEarly).filter((value) => value !== null);
      if (plan.expectsEarly && early.length) {
        window.showcaseTelemetry?.support("ServiceWorkerAutoPreload", early.includes(true) ? "supported" : "unsupported");
      }
      run.focus();
    } else {
      status.textContent = "The last test stopped before the end. Run it again.";
    }
    cleanUp(plan.steps);
  }
  if (!supported) {
    status.textContent = "This browser has no service workers here, so nothing can be tested.";
    setOff(true, run);
    return;
  }

  cancel.addEventListener("click", () => stop?.());
  run.addEventListener("click", async () => {
    if (run.getAttribute("aria-disabled") === "true") return;
    setOff(true, run);
    cancel.hidden = false;
    const id = crypto.randomUUID().slice(0, 8);
    const list = steps().map((step, index) => ({ ...step, copy: step.again === undefined ? `${id}-${index}-` : `${id}-${step.again}-` }));
    const controller = new AbortController();
    stop = () => controller.abort();
    try {
      status.textContent = "Starting the workers.";
      await Promise.all(list.filter((step) => step.again === undefined).map(register));
      controller.signal.throwIfAborted();
      await countDown(controller.signal);
      const framed = list.filter((step) => step.framed);
      const results = [];
      for (const step of framed) results.push({ ...await loadFrame(step, controller.signal), step });
      controller.signal.throwIfAborted();
      save({
        home: location.pathname,
        steps: [...framed, ...list.filter((step) => !step.framed)],
        results,
        expectsEarly: list.some((step) => !step.framed && ["fallback", "same-request"].includes(step.handler)),
      });
      location.replace(addressOf(list.find((step) => !step.framed)));
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "Cancelled. The workers were removed." : `The test failed: ${error.message}`;
      await cleanUp(list);
      cancel.hidden = true;
      setOff(false, run);
    }
  });

  async function countDown(signal) {
    const end = performance.now() + IDLE_SECONDS * 1000;
    const clock = $("clock");
    status.textContent = `Waiting ${IDLE_SECONDS} seconds for the browser to stop the workers. Then this tab visits the test pages and comes back.`;
    try {
      await new Promise((resolve, reject) => {
        const tick = setInterval(() => {
          const left = Math.ceil((end - performance.now()) / 1000);
          clock.textContent = left > 0 ? `${left} s left` : "";
          if (left <= 0) {
            clearInterval(tick);
            resolve();
          }
        }, 500);
        signal.addEventListener("abort", () => {
          clearInterval(tick);
          reject(new DOMException("", "AbortError"));
        }, { once: true });
      });
    } finally {
      clock.textContent = "";
    }
  }
}

function loadFrame(step, signal) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.title = "Test page in a frame";
    frame.src = addressOf(step);
    const timer = setTimeout(() => finish(reject, new Error("The frame did not answer.")), 8000);
    const onMessage = (event) => {
      if (event.source === frame.contentWindow && event.data?.autoPreload) finish(resolve, event.data.autoPreload);
    };
    const finish = (settle, value) => {
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      signal.removeEventListener("abort", onAbort);
      frame.remove();
      settle(value);
    };
    const onAbort = () => finish(reject, signal.reason);
    signal.addEventListener("abort", onAbort);
    addEventListener("message", onMessage);
    $("frames").append(frame);
  });
}

const middle = (numbers) => numbers.toSorted((a, b) => a - b)[Math.floor(numbers.length / 2)];
export const median = (results, key) => middle(results.map((result) => result[key]));
export const yesNo = (value) => value === null ? "Cannot tell" : value ? "Yes" : "No";
