// Failure-mode scenarios for the worker Profiler. Loaded by probe-worker.js
// (served WITH Document-Policy: js-profiling), by no-policy/probe-worker.js
// (served WITHOUT it) and as the body of a blob: worker built by the page.
// Each scenario reports what the real API returned or threw; nothing is faked.
"use strict";

const describe = (error) => (error && error.name ? `${error.name}: ${error.message}` : String(error));

function busy(ms) {
  const end = performance.now() + ms;
  let h = 0;
  while (performance.now() < end) {
    for (let i = 0; i < 20000; i++) h = (h * 31 + i) | 0;
  }
  return h;
}

const scenarios = {
  // Plain construction: the policy gate and the flag gate.
  async construct() {
    const profiler = new Profiler({ sampleInterval: 10, maxBufferSize: 10000 });
    busy(120);
    const trace = await profiler.stop();
    return { ok: true, detail: `constructed; sampleInterval ${profiler.sampleInterval} ms; ${trace.samples.length} samples in 120 ms` };
  },
  // Spec step 1: a negative interval throws RangeError before the policy check.
  async negativeInterval() {
    const profiler = new Profiler({ sampleInterval: -1, maxBufferSize: 100 });
    await profiler.stop();
    return { ok: true, detail: "constructed with sampleInterval -1 (no RangeError)" };
  },
  // maxBufferSize is a required dictionary member.
  async missingBuffer() {
    const profiler = new Profiler({ sampleInterval: 10 });
    await profiler.stop();
    return { ok: true, detail: "constructed without maxBufferSize (no TypeError)" };
  },
  // A tiny buffer: samplebufferfull fires and the session moves to stopped.
  async bufferFull() {
    const profiler = new Profiler({ sampleInterval: 1, maxBufferSize: 3 });
    let firedAt = null;
    // event.timeStamp is when the event was created, not when the listener ran,
    // so it shows when the buffer filled even though the busy loop blocks the task.
    profiler.addEventListener("samplebufferfull", (event) => {
      firedAt = event.timeStamp;
    });
    const t0 = performance.now();
    busy(400);
    // Let the queued event task run before reading state.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stoppedFlag = profiler.stopped;
    let stopResult;
    try {
      const trace = await profiler.stop();
      const last = trace.samples.at(-1);
      stopResult = `stop() resolved with ${trace.samples.length} samples` +
        (last ? `, last sample ${Math.round(last.timestamp - t0)} ms in` : "");
    } catch (error) {
      stopResult = `stop() rejected: ${describe(error)}`;
    }
    return {
      ok: true,
      detail: `samplebufferfull ${firedAt === null ? "did not fire" : `fired ${Math.round(firedAt - t0)} ms in`}; ` +
        `profiler.stopped = ${stoppedFlag}; ${stopResult}`,
      firedAt: firedAt !== null,
      stoppedFlag,
      stopResult,
    };
  },
  // Spec: stop() on a stopped session returns a promise rejected with InvalidStateError.
  async doubleStop() {
    const profiler = new Profiler({ sampleInterval: 10, maxBufferSize: 1000 });
    await profiler.stop();
    try {
      await profiler.stop();
      return { ok: true, detail: "second stop() resolved" };
    } catch (error) {
      return { ok: true, detail: `second stop() rejected: ${describe(error)}`, name: error.name };
    }
  },
  // The UA picks the real interval; requested values are rounded.
  async intervalRounding() {
    const out = [];
    for (const requested of [0, 1, 7, 10, 15, 33]) {
      const profiler = new Profiler({ sampleInterval: requested, maxBufferSize: 100 });
      out.push(`${requested} -> ${profiler.sampleInterval}`);
      await profiler.stop();
    }
    return { ok: true, detail: `requested -> granted (ms): ${out.join(", ")}` };
  },
};

self.addEventListener("message", async (event) => {
  const { id, scenario } = event.data || {};
  if (!(scenario in scenarios)) return;
  if (typeof self.Profiler !== "function") {
    self.postMessage({ id, scenario, ok: false, missing: true, detail: "self.Profiler is undefined in this worker" });
    return;
  }
  try {
    const result = await scenarios[scenario]();
    self.postMessage({ id, scenario, ...result });
  } catch (error) {
    self.postMessage({ id, scenario, ok: false, name: error && error.name, detail: describe(error) });
  }
});
self.postMessage({ ready: true, hasProfiler: typeof self.Profiler === "function" });
