// Shared by the concept pages in this folder. Runs a real navigation in an
// iframe through 302 responses served by ../_server.ts and resolves with the
// PerformanceNavigationTiming entry that the destination page read.
(function () {
  "use strict";
  const BASE = "/v151/cross-origin-redirect-timing-opt-in";
  let pair;

  // Resolves to { a, b }: this page's origin and a second origin that serves the
  // same routes. Rejects when this deployment has no working second origin.
  function origins() {
    pair ??= (async () => {
      const { partner } = await (await fetch(`${BASE}/partner`, { cache: "no-store" })).json();
      if (!partner) throw new Error("this host has no second origin configured");
      const reply = await fetch(`${partner}${BASE}/partner`, { cache: "no-store" }).catch(() => null);
      if (!reply?.ok) throw new Error(`the second origin ${partner} did not answer`);
      return { a: location.origin, b: partner };
    })();
    pair.catch(() => { pair = undefined; }); // allow a retry
    return pair;
  }

  async function hopUrl({ chain, land = "a", delay = 0, hopReferrerPolicy = "", run }) {
    const { a, b } = await origins();
    const url = new URL(`${BASE}/hop`, chain[0].startsWith("b") ? b : a);
    url.search = new URLSearchParams({ a, chain: chain.join(","), land, delay, run });
    if (hopReferrerPolicy) url.searchParams.set("hoprp", hopReferrerPolicy);
    return url.href;
  }

  // chain: ["b:star", "b:none"], one item per redirect. The letter is the origin
  // that answers (a = this page, b = the second origin), the word is what it sends:
  // none | star | dest (the destination's origin) | page (this page) | other.
  async function navigate(options) {
    const run = Math.random().toString(36).slice(2);
    const src = await hopUrl({ ...options, run });
    const frame = document.createElement("iframe");
    frame.title = "Redirect destination";
    frame.className = "probe-frame";
    if (options.referrerPolicy) frame.referrerPolicy = options.referrerPolicy;
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("the destination did not report within 10 s")), 10000);
        addEventListener("message", function onMessage(event) {
          if (event.source !== frame.contentWindow || event.data?.run !== run) return;
          removeEventListener("message", onMessage);
          clearTimeout(timer);
          resolve({ ...event.data, exposed: event.data.entry.redirectCount > 0 });
        });
        frame.src = src;
        document.body.append(frame);
      });
    } finally {
      frame.remove();
    }
  }

  const ms = (value) => `${Math.round(value * 10) / 10} ms`;

  function rows(body, list) {
    const heads = [...body.closest("table").querySelectorAll("thead th")].map((th) => th.textContent);
    body.replaceChildren(...list.map((cells) => {
      const tr = document.createElement("tr");
      cells.forEach((cell, i) => {
        const el = document.createElement(i ? "td" : "th");
        if (!i) el.scope = "row";
        else el.dataset.label = heads[i];
        el.textContent = cell?.text ?? cell;
        if (cell?.state) el.className = cell.state;
        tr.append(el);
      });
      return tr;
    }));
  }

  function checks(details, body, run) {
    details.addEventListener("toggle", async () => {
      if (!details.open) return;
      body.replaceChildren();
      try {
        rows(body, (await run()).map(({ check, expected, measured }) => [
          check, String(expected), String(measured),
          expected === measured ? { text: "pass", state: "good" } : { text: "fail", state: "bad" },
        ]));
      } catch (error) {
        rows(body, [["Could not run", "", error.message, { text: "blocked", state: "bad" }]]);
      }
    });
  }

  window.redirectLab = { origins, navigate, ms, rows, checks };
})();
