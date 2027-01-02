// Runs in the page that is being loaded. It reads its own navigation entry,
// asks the worker when it was ready, and then goes to the next test.
import { finishStep, readPlan } from "./lab.js";

async function askWorker() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return null;
  const { port1, port2 } = new MessageChannel();
  return await new Promise((resolve) => {
    port1.onmessage = (event) => resolve(event.data);
    setTimeout(() => resolve(null), 3000);
    worker.postMessage("when", [port2]);
  });
}

async function measure() {
  const [entry] = performance.getEntriesByType("navigation");
  const worker = await askWorker();
  const since = (time) => time == null ? null : time - performance.timeOrigin;
  return {
    requestStart: entry.requestStart,
    responseStart: entry.responseStart,
    shownAt: entry.domInteractive,
    transferSize: entry.transferSize,
    deliveryType: entry.deliveryType,
    workerStart: entry.workerStart,
    startedAt: since(worker?.startedAt),
    readyAt: since(worker?.readyAt),
    preloadSeen: worker?.preloadSeen ?? null,
  };
}

const framed = window !== top;
const plan = framed ? null : readPlan();
if (plan) document.getElementById("back").href = plan.home;
if (framed || plan) {
  const result = await measure();
  if (framed) parent.postMessage({ autoPreload: result }, location.origin);
  else finishStep(result);
} else {
  document.getElementById("state").textContent = "No test is running. Start one from a demo page.";
}
