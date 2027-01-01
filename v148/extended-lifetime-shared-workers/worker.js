// The shared worker behind every page in this folder.
// It sends a heartbeat on a BroadcastChannel, so a page can watch the worker
// without connecting to it. Connecting would keep the worker alive.

importScripts(new URL("./save.js", self.location).href);

const id = Math.random().toString(36).slice(2, 6);
const startedAt = Date.now();
const channel = new BroadcastChannel("extended-lifetime-lab");
let connections = 0;
let count = 0;
let results = [];
let queue = [];
let held = false;
let sent = 0;

const state = () => ({ name: self.name, id, startedAt, at: Date.now(), connections, count, waiting: queue.length, held, sent });
const report = (type, detail = {}) => channel.postMessage({ type, ...state(), ...detail });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

setInterval(() => report("beat"), 250); // small: the queue itself is never sent
setInterval(() => { count++; }, 1000);

self.onconnect = ({ ports: [port] }) => {
  connections++;
  report("connected");
  port.postMessage({ type: "hello", id, count, results, queue });
  results = [];
  port.onmessage = ({ data }) => commands[data.type]?.(data, port);
};

const commands = {
  // Closing the global scope is the only way a worker can end itself.
  stop() {
    report("closing");
    self.close();
  },

  async fetch({ url }) {
    report("fetch-start");
    const response = await fetch(url);
    report("fetch-end", { status: response.status });
  },

  // Keeps the result until some page connects and collects it.
  async task({ task, ms }) {
    report("task-start", { task });
    await wait(ms);
    results.push({ task, finishedAt: Date.now() });
    report("task-end", { task });
  },

  collect(_, port) {
    port.postMessage({ type: "results", id, results });
    results = [];
  },

  enqueue({ item }) {
    queue.push(item);
    report("queued", { item });
    drain();
  },

  hold({ value }) {
    held = value;
    report("held");
    drain();
  },

  async save({ key, draft }) {
    report("save-start", { key });
    await saveDraft(key, draft);
    report("save-end", { key });
  },
};

let draining = false;
async function drain() {
  if (draining) return;
  draining = true;
  while (queue.length && !held) {
    const item = queue[0];
    try {
      const response = await fetch(item.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      held = true;
      report("send-failed", { error: error.message });
      break;
    }
    queue.shift();
    sent++;
    report("sent", { item });
  }
  draining = false;
}
