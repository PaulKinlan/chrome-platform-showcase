// Shared by the duplicate navigation pages: starts the slow-document service worker, runs a pair of navigations in an
// iframe, and reports what really happened (requests started, which click the loaded document belongs to).
(() => {
  "use strict";
  const base = new URL("./", document.currentScript.src);
  const scope = new URL("slow/", base).href;
  const listeners = new Set();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function start() {
    if (!navigator.serviceWorker) throw new Error("This browser has no service worker here, so the slow test document cannot run.");
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type === "slow-doc-request") for (const fn of listeners) fn(event.data);
    });
    navigator.serviceWorker.startMessages();
    const registration = await navigator.serviceWorker.register(new URL("slow-doc-sw.js", base), { scope });
    const worker = registration.active ?? registration.waiting ?? registration.installing;
    if (worker.state !== "activated") {
      await new Promise((resolve, reject) => {
        worker.addEventListener("statechange", () => {
          if (worker.state === "activated") resolve();
          if (worker.state === "redundant") reject(new Error("The service worker stopped before it was ready."));
        });
      });
    }
  }
  const ready = start();
  ready.catch(() => {}); // Each page shows the reason itself.

  function makeFrame(slot, name) {
    const frame = document.createElement("iframe");
    frame.name = name;
    frame.title = "Slow document";
    slot.replaceChildren(frame);
    return frame;
  }
  const newUrl = (ms) => scope + "?run=" + Math.random().toString(36).slice(2) + "&ms=" + ms;

  // Watches one frame from `t0` until the slow document has loaded and no later step is pending.
  function watch(frame, url, t0) {
    const run = new URL(url).searchParams.get("run");
    const requests = [];
    const onRequest = (data) => { if (data.run === run) requests.push(performance.now() - t0); };
    listeners.add(onRequest);
    let onLoad;
    const loaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The slow document did not load within 12 seconds.")), 12000);
      onLoad = () => {
        const win = frame.contentWindow;
        if (!win || !win.location.href.includes("run=" + run)) return;
        clearTimeout(timer);
        resolve({ requests, loadedAt: performance.now() - t0, startedAt: win.performance.timeOrigin - performance.timeOrigin - t0 });
      };
      frame.addEventListener("load", onLoad);
    });
    return loaded.finally(() => { listeners.delete(onRequest); frame.removeEventListener("load", onLoad); });
  }

  // steps are functions; each starts one navigation in the frame. gap is the time between them.
  async function runPair({ slot, steps, gap = 500, ms = 2000 }) {
    await ready;
    const name = "slow-" + Math.random().toString(36).slice(2);
    const frame = makeFrame(slot, name);
    const url = newUrl(ms);
    const link = Object.assign(document.createElement("a"), { href: url, target: name, hidden: true });
    document.body.append(link);
    const t0 = performance.now();
    const result = watch(frame, url, t0);
    try {
      const clicks = [];
      for (const [i, step] of steps.entries()) {
        if (i) await wait(gap);
        clicks.push(performance.now() - t0);
        step({ frame, win: frame.contentWindow, url, link });
      }
      return { ...(await result), clicks };
    } finally {
      link.remove();
    }
  }

  // Draws clicks and requests on one shared time axis. Text beside each bar carries the same facts.
  function drawLanes(el, { clicks, requests, loadedAt }) {
    const end = Math.max(loadedAt, 1);
    const pct = (t) => Math.min(Math.max((t / end) * 100, 0), 99) + "%";
    const lane = (label, bars) => {
      const row = Object.assign(document.createElement("div"), { className: "lane" });
      const track = Object.assign(document.createElement("div"), { className: "track" });
      for (const b of bars) {
        const bar = Object.assign(document.createElement("span"), { className: "bar" });
        bar.dataset.kind = b.kind;
        bar.style.insetInlineStart = pct(b.from);
        if (b.to !== undefined) bar.style.inlineSize = ((b.to - b.from) / end) * 100 + "%";
        track.append(bar);
      }
      row.append(Object.assign(document.createElement("span"), { textContent: label }), track);
      return row;
    };
    const sec = (t) => (t / 1000).toFixed(1) + " s";
    const rows = [lane("Clicks at " + clicks.map(sec).join(" and "), clicks.map((t) => ({ kind: "click", from: t })))];
    requests.forEach((from, i) => {
      const last = i === requests.length - 1;
      const to = last ? loadedAt : requests[i + 1];
      rows.push(lane("Request " + (i + 1) + (last ? ": loaded at " + sec(loadedAt) : ": cancelled at " + sec(to)), [{ kind: last ? "kept" : "dropped", from, to }]));
    });
    el.replaceChildren(...rows);
  }

  function renderChecks(id, rows) {
    document.getElementById(id).replaceChildren(...rows.map((r) => {
      const tr = document.createElement("tr");
      for (const text of [r.check, r.expected, r.measured]) tr.append(Object.assign(document.createElement("td"), { textContent: String(text) }));
      tr.append(Object.assign(document.createElement("td"), { textContent: r.pass ? "pass" : "fail", className: r.pass ? "pass" : "fail" }));
      return tr;
    }));
  }
  let reported = false;
  function report(ignored) {
    if (reported) return;
    reported = true;
    window.showcaseTelemetry?.support("duplicate document navigation ignored", ignored ? "supported" : "unsupported");
  }
  window.dupLab = { ready, wait, makeFrame, newUrl, watch, runPair, drawLanes, renderChecks, report, scope };
})();
