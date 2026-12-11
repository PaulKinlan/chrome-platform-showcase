// SharedWorker script for the v163 "Dedicated workers in shared workers" pages.
// Every client page (and every iframe "tab") connects to this hub. The hub either starts a
// dedicated worker ITSELF (`new Worker()` inside SharedWorkerGlobalScope, the feature) or adopts
// a MessagePort that a tab wired to a dedicated worker the TAB owns (the workaround used today).
"use strict";

const ports = new Set();
const jobs = new Map(); // jobId -> { mode, worker?, port?, lastProgress, startedAt }
let nextJob = 1;

function broadcast(msg) {
  for (const p of ports) {
    try { p.postMessage(msg); } catch (e) { /* a closed client */ }
  }
}

function errorInfo(e) {
  return { name: (e && e.name) || "Error", message: String((e && e.message) || e) };
}

// The exact surface: is Worker exposed here, and does constructing one succeed?
function probe() {
  const out = {
    global: self.constructor && self.constructor.name,
    typeofWorker: typeof Worker,
    workerInSelf: "Worker" in self,
    constructed: null,
    error: null,
    childReply: null,
  };
  if (typeof Worker !== "function") {
    try { new Worker("child-worker.js"); } catch (e) { out.error = errorInfo(e); }
    return Promise.resolve(out);
  }
  return new Promise((resolve) => {
    let w;
    try {
      w = new Worker("child-worker.js");
      out.constructed = true;
    } catch (e) {
      out.constructed = false;
      out.error = errorInfo(e);
      resolve(out);
      return;
    }
    const t = setTimeout(() => { w.terminate(); out.childReply = "no reply in 3 s"; resolve(out); }, 3000);
    w.onmessage = (ev) => {
      if (ev.data && ev.data.ev === "pong") {
        clearTimeout(t);
        out.childReply = ev.data;
        w.terminate();
        resolve(out);
      }
    };
    w.onerror = (ev) => { clearTimeout(t); out.error = { name: "error event", message: ev.message || "script failed to load" }; resolve(out); };
    w.postMessage({ cmd: "ping" });
  });
}

function relay(jobId, data) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (data.ev === "progress") job.lastProgress = data;
  broadcast(Object.assign({}, data, { ev: "job", event: data.ev, jobId, mode: job.mode, clients: ports.size }));
  if (data.ev === "done") {
    if (job.worker) job.worker.terminate();
    jobs.delete(jobId);
  }
}

function startNativeJob(limit) {
  const jobId = nextJob++;
  try {
    const w = new Worker("child-worker.js");
    jobs.set(jobId, { mode: "native", worker: w, startedAt: Date.now() });
    w.onmessage = (ev) => relay(jobId, ev.data);
    w.onerror = (ev) => { broadcast({ ev: "job", jobId, mode: "native", event: "error", error: { name: "error event", message: ev.message } }); };
    w.postMessage({ cmd: "primes", limit });
    broadcast({ ev: "job", jobId, mode: "native", event: "started", clients: ports.size });
  } catch (e) {
    broadcast({ ev: "job", jobId, mode: "native", event: "refused", error: errorInfo(e), clients: ports.size });
  }
}

function adoptTabWorker(port, limit, owner) {
  const jobId = nextJob++;
  jobs.set(jobId, { mode: "tab-owned", port, owner, startedAt: Date.now() });
  port.onmessage = (ev) => relay(jobId, ev.data);
  // Chrome fires "close" on the hub's end when the owning document goes away (if supported).
  port.addEventListener("close", () => broadcast({ ev: "job", jobId, mode: "tab-owned", event: "port-closed", owner }));
  port.start();
  port.postMessage({ cmd: "primes", limit });
  broadcast({ ev: "job", jobId, mode: "tab-owned", event: "started", owner, clients: ports.size });
}

// The worker-tree experiments: each one returns a short, honest outcome string.
function spawnCase(label, make, msg, waitMs) {
  return new Promise((resolve) => {
    let w;
    try { w = make(); } catch (e) { resolve({ label, outcome: "threw " + e.name + ": " + e.message }); return; }
    const t = setTimeout(() => { try { w.terminate(); } catch (e) {} resolve({ label, outcome: "no reply in " + waitMs + " ms" }); }, waitMs);
    w.onmessage = (ev) => { clearTimeout(t); try { w.terminate(); } catch (e) {} resolve({ label, outcome: "replied", data: ev.data }); };
    w.onerror = (ev) => { clearTimeout(t); ev.preventDefault && ev.preventDefault(); resolve({ label, outcome: "error event" + (ev.message ? ": " + ev.message : "") }); };
    try { w.postMessage(msg); } catch (e) { clearTimeout(t); resolve({ label, outcome: "postMessage threw " + e.name }); }
  });
}

async function treeExperiments() {
  if (typeof Worker !== "function") {
    return [{ label: "all cases", outcome: "skipped: typeof Worker is " + typeof Worker + " in " + (self.constructor && self.constructor.name) }];
  }
  const out = [];
  out.push(await spawnCase("classic child", () => new Worker("child-worker.js"), { cmd: "ping" }, 3000));
  out.push(await spawnCase("module child", () => new Worker("child-module.js", { type: "module" }), { cmd: "ping" }, 3000));
  const blobURL = URL.createObjectURL(new Blob(["onmessage = () => postMessage({ ev: 'pong', from: 'blob', origin: self.origin })"], { type: "text/javascript" }));
  out.push(await spawnCase("blob: URL child", () => new Worker(blobURL), { cmd: "ping" }, 3000));
  URL.revokeObjectURL(blobURL);
  out.push(await spawnCase("data: URL child (opaque origin)", () => new Worker("data:text/javascript,onmessage=()=>postMessage({ev:'pong',from:'data',origin:self.origin})"), { cmd: "ping" }, 3000));
  out.push(await spawnCase("grandchild (child starts its own worker)", () => new Worker("child-worker.js"), { cmd: "grandchild" }, 4000));
  out.push(await spawnCase("missing script (404)", () => new Worker("no-such-worker.js"), { cmd: "ping" }, 3000));
  out.push(await spawnCase("cross-origin URL", () => new Worker("https://example.com/worker.js"), { cmd: "ping" }, 3000));
  return out;
}

self.onconnect = (event) => {
  const port = event.ports[0];
  ports.add(port);
  port.onmessage = async (ev) => {
    const msg = ev.data || {};
    if (msg.cmd === "probe") port.postMessage({ ev: "probe", result: await probe(), clients: ports.size });
    else if (msg.cmd === "start-native") startNativeJob(msg.limit);
    else if (msg.cmd === "adopt") adoptTabWorker(ev.ports[0], msg.limit, msg.owner);
    else if (msg.cmd === "tree") port.postMessage({ ev: "tree", results: await treeExperiments() });
    else if (msg.cmd === "bye") ports.delete(port);
    else if (msg.cmd === "status") {
      port.postMessage({ ev: "status", clients: ports.size, jobs: [...jobs.entries()].map(([id, j]) => ({ id, mode: j.mode, last: j.lastProgress || null })) });
    }
  };
  port.addEventListener("close", () => { ports.delete(port); });
  port.start();
  port.postMessage({ ev: "hello", clients: ports.size });
};
