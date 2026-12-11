// Module variant of the child worker: proves `new Worker(url, { type: "module" })` from a shared worker.
const where = import.meta.url.split("/").slice(-1)[0];
self.onmessage = () => postMessage({ ev: "pong", from: "module", script: where, global: self.constructor.name });
