// A worker that runs many short tasks and keeps three records of the backlog:
// a per-task timer, a repeating tick, and the browser's own observer.
const TASK_LIMIT = 50; // the usual "long task" threshold, in ms
const TICK_MS = 16;

let slowTasks = [];
let lateTicks = [];
let entries = [];
let lastTick = performance.now();

const hasLoAF = PerformanceObserver.supportedEntryTypes.includes("long-animation-frame");
let observer = null;
if (hasLoAF) {
  observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
  observer.observe({ type: "long-animation-frame" });
}

// The tick runs only during a test, from "reset" until the report is sent.
let ticker = 0;
function startTick() {
  clearInterval(ticker);
  lastTick = performance.now();
  ticker = setInterval(() => {
    const now = performance.now();
    if (now - lastTick > TASK_LIMIT) lateTicks.push(now - lastTick);
    lastTick = now;
  }, TICK_MS);
}

function busy(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

function shortTask(ms) {
  const start = performance.now();
  busy(ms);
  const took = performance.now() - start;
  if (took > TASK_LIMIT) slowTasks.push(took);
}

function describe(entry) {
  return {
    startTime: entry.startTime,
    duration: entry.duration,
    blockingDuration: entry.blockingDuration,
    scriptCount: entry.scriptCount,
    scripts: entry.scripts.map((s) => ({
      duration: s.duration,
      invoker: s.invoker,
      invokerType: s.invokerType,
      sourceFunctionName: s.sourceFunctionName,
    })),
  };
}

let firstStart = null;

self.onmessage = ({ data }) => {
  if (data.type === "hello") {
    self.postMessage({ type: "ready", hasLoAF });
  } else if (data.type === "reset") {
    slowTasks = [];
    lateTicks = [];
    observer?.takeRecords();
    entries = [];
    firstStart = null;
    startTick();
    self.postMessage({ type: "reset" });
  } else if (data.type === "task") {
    firstStart ??= performance.now();
    shortTask(data.ms);
  } else if (data.type === "ping") {
    self.postMessage({ type: "pong", busyFor: firstStart === null ? 0 : performance.now() - firstStart });
  } else if (data.type === "report") {
    // The entry is delivered after the worker has gone idle, so wait for it.
    const from = firstStart;
    setTimeout(() => {
      clearInterval(ticker);
      if (observer) entries.push(...observer.takeRecords());
      const mine = entries.filter((e) => from !== null && e.startTime + e.duration >= from);
      self.postMessage({ type: "report", hasLoAF, slowTasks, lateTicks, entries: mine.map(describe) });
    }, 400);
  }
};
