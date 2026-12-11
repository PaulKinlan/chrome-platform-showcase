// Shared helpers for the v161 "Make timeline names global by default" pages.
(() => {
  // Which timeline drives an element's first CSS animation? Returns a readable label.
  function bound(el) {
    const anim = el.getAnimations()[0];
    const t = anim?.timeline;
    if (!t) return { kind: "none", label: "no timeline (unresolved name)" };
    if (t instanceof DocumentTimeline) return { kind: "document", label: "the document timeline" };
    const node = t.source ?? t.subject;
    const name = node?.dataset?.label || node?.id || node?.tagName?.toLowerCase() || "?";
    return { kind: "scroll", label: t.constructor.name + " of " + name, node };
  }

  // Exact probe: a sibling (not an ancestor) declares scroll-timeline-name, no timeline-scope anywhere.
  // Global names bind it; the old ancestor-only lookup leaves the animation with no timeline.
  function probe() {
    if (!CSS.supports("scroll-timeline-name", "--x")) return { state: "missing", detail: "scroll-timeline-name is not supported" };
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:absolute;inset-inline-start:-10000px;inline-size:100px";
    host.innerHTML = '<div style="overflow:auto;block-size:50px;scroll-timeline-name:--tl-probe"><div style="block-size:200px"></div></div>' +
      '<div style="block-size:4px;animation:tl-fill linear both;animation-timeline:--tl-probe"></div>';
    document.body.append(host);
    const r = bound(host.lastElementChild);
    host.remove();
    return { state: r.kind === "scroll" ? "global" : "local", detail: r.label };
  }

  function paintBanner(r) {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    line.textContent = {
      global: "This browser resolves timeline names globally: a sibling's scroll-timeline-name bound without timeline-scope.",
      local: "This browser still uses the old lookup: a sibling's scroll-timeline-name did not bind without timeline-scope (" + r.detail + "). Turn on the flag to see global names.",
      missing: "This browser does not support named scroll timelines.",
    }[r.state];
    banner.dataset.tier = r.state === "global" ? "supported" : r.state === "local" ? "flag" : "missing";
  }

  function renderChecks(id, rows) {
    const body = document.getElementById(id);
    body.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      for (const v of [r.check, r.expected, r.measured]) {
        const td = document.createElement("td");
        td.textContent = v;
        tr.append(td);
      }
      const td = document.createElement("td");
      td.className = r.pass ? "pass" : "fail";
      td.textContent = r.pass ? "pass" : "fail";
      tr.append(td);
      body.append(tr);
    }
  }

  const result = probe();
  paintBanner(result);
  window.showcaseTelemetry?.support("CSS timeline names global by default", result.state === "global" ? "supported" : result.state === "local" ? "flag" : "unsupported", result);
  window.tlLab = { bound, probe, result, renderChecks };
})();
