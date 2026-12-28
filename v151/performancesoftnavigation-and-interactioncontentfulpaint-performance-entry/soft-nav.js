// Shared by the concept pages in this folder.
(function () {
  "use strict";
  const types = globalThis.PerformanceObserver?.supportedEntryTypes ?? [];
  const has = (type) => types.includes(type);

  function reportSupport(type) {
    const el = document.getElementById("support");
    el.textContent = has(type)
      ? `This browser records ${type} entries.`
      : `This browser does not list ${type} in PerformanceObserver.supportedEntryTypes, so no entries will appear below. Chrome 159 records them without any flag. The controls still work.`;
    window.showcaseTelemetry?.support(`PerformanceObserver ${type}`, has(type) ? "supported" : "unsupported", {});
  }

  function observe(type, callback) {
    if (!has(type)) return null;
    const observer = new PerformanceObserver((list) => list.getEntries().forEach(callback));
    observer.observe({ type, buffered: true });
    return observer;
  }

  function rows(body, list) {
    const heads = [...body.closest("table").querySelectorAll("thead th")].map((th) => th.textContent);
    body.replaceChildren(...list.map((cells) => {
      const tr = document.createElement("tr");
      cells.forEach((cell, i) => {
        const el = document.createElement(i ? "td" : "th");
        if (!i) el.scope = "row";
        else el.dataset.label = heads[i];
        el.textContent = cell;
        tr.append(el);
      });
      return tr;
    }));
  }

  const ms = (value) => `${Math.round(value)} ms`;
  const path = (url) => { const u = new URL(url, location.href); return (u.search + u.hash) || u.pathname.split("/").at(-2) + "/"; };
  const element = (entry) => {
    const el = entry?.largestContentfulPaint?.element;
    return el ? `<${el.localName}>` : "(removed)";
  };
  const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

  window.softNav = { has, reportSupport, observe, rows, ms, path, element, wait };
})();
