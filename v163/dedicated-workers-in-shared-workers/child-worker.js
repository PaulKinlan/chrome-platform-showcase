// Dedicated worker for the v163 pages. It runs the CPU-heavy part: counting primes in chunks and
// reporting progress, so a page can see whether the job is still alive after its creator is gone.
"use strict";

function isPrime(n) {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

function primes(limit, reply) {
  const chunk = 20000;
  let n = 0, count = 0;
  const t0 = Date.now();
  function step() {
    const end = Math.min(limit, n + chunk);
    for (; n < end; n++) if (isPrime(n)) count++;
    reply({ ev: "progress", done: n, limit, count, ms: Date.now() - t0 });
    if (n < limit) setTimeout(step, 30);
    else reply({ ev: "done", limit, count, ms: Date.now() - t0 });
  }
  step();
}

function handle(msg, reply) {
  if (msg.cmd === "ping") reply({ ev: "pong", from: "classic", global: self.constructor && self.constructor.name, origin: self.origin });
  else if (msg.cmd === "primes") primes(Number(msg.limit) || 400000, reply);
  else if (msg.cmd === "grandchild") {
    if (typeof Worker !== "function") { reply({ ev: "pong", grandchild: "typeof Worker is " + typeof Worker }); return; }
    const g = new Worker("child-worker.js");
    g.onmessage = (ev) => { g.terminate(); reply({ ev: "pong", from: "child", grandchild: ev.data }); };
    g.onerror = () => reply({ ev: "pong", grandchild: "error event" });
    g.postMessage({ cmd: "ping" });
  }
}

// Started by a hub (messages arrive on the worker's own port) ...
self.onmessage = (ev) => {
  // ... or wired by a tab: the first message transfers a MessagePort to the hub.
  if (ev.data && ev.data.cmd === "wire" && ev.ports[0]) {
    const port = ev.ports[0];
    port.onmessage = (e) => handle(e.data || {}, (m) => port.postMessage(m));
    return;
  }
  handle(ev.data || {}, (m) => self.postMessage(m));
};
