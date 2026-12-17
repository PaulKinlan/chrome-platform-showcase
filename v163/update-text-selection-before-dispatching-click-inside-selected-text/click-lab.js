// Shared recorder for the v163 "Update text selection before dispatching click inside selected text" pages
// (classic script, defines window.clickLab).
//
// The change (crbug.com/40686462): when a mouse press lands inside selected text and is released without a drag, Blink
// waits for the release to tell a click from a drag, then collapses the selection to the caret. Today that collapse runs
// after the click event, so a click handler still sees the old range. Behind runtime feature SelectionCollapseBeforeClick
// (Chromium CL 8989793, still in review on 2026-12-17) the collapse runs once after an uncanceled mouseup and before
// click. Canceling mouseup keeps the range either way (WPT click-in-selection-cancel.tentative.html).
//
// There is no API to ask which order a browser uses, and synthetic events (el.click(), dispatchEvent) never move the
// selection, so the only probe is a real click by the visitor. The recorder snapshots the selection at pointerdown,
// mousedown, mouseup, click entry and one task after click, then classifies the click:
//   "caret-at-click"   - collapsed at click entry, at a different place than the press range: the new order
//   "old-range-at-click" - click saw the press range, and it collapsed only afterwards: the old order
//   "range-kept"       - still a range after the click (mouseup was canceled, or a touch tap kept the selection)
//   "not-in-selection" - the press did not start inside a non-empty selection, so the feature does not apply
(function () {
  function textOffsets(el) {
    if (el.isContentEditable) {
      const sel = getSelection();
      if (!sel.rangeCount || !el.contains(sel.anchorNode)) return { start: null, end: null, collapsed: true, dir: "none" };
      const r = sel.getRangeAt(0);
      const pre = document.createRange();
      pre.selectNodeContents(el);
      pre.setEnd(r.startContainer, r.startOffset);
      const start = pre.toString().length;
      return { start, end: start + r.toString().length, collapsed: r.collapsed, dir: sel.direction || "none" };
    }
    return { start: el.selectionStart, end: el.selectionEnd, collapsed: el.selectionStart === el.selectionEnd, dir: el.selectionDirection };
  }
  function fmt(s) {
    if (s.start === null) return "(no selection in target)";
    return s.collapsed ? "caret at " + s.start : "range " + s.start + "-" + s.end;
  }
  function selectAll(el) {
    el.focus();
    if (el.isContentEditable) getSelection().selectAllChildren(el);
    else el.select();
  }
  // mutated: the page's own click handler changed the selection, so the after-click snapshot says nothing about the
  // browser; a range at click entry then counts as the old order unless mouseup was canceled.
  function classify(snaps, flags) {
    const f = flags || {};
    const press = snaps.mousedown || snaps.pointerdown;
    const atClick = snaps.click;
    const after = snaps.task;
    if (!press || !atClick || press.collapsed || press.start === null) return "not-in-selection";
    if (atClick.collapsed) return atClick.start !== press.start || atClick.end !== press.end ? "caret-at-click" : "not-in-selection";
    if (f.mouseupCanceled || f.pointerType === "touch" || f.pointerType === "pen") return "range-kept"; // the change is about mouse releases
    if (f.mutated || (after && after.collapsed)) return "old-range-at-click";
    return "range-kept";
  }
  const LABEL = {
    "caret-at-click": "New order: click saw the caret where you clicked.",
    "old-range-at-click": "Old order: click saw the whole selected range; the caret moved after click.",
    "range-kept": "Click saw the range and it was kept: mouseup was canceled, or this was a touch tap, which keeps a selection and is outside this change.",
    "not-in-selection": "The press did not start inside a selection, so the change does not apply. Select text first.",
  };
  const KIND = { "caret-at-click": "new", "old-range-at-click": "old", "range-kept": "kept", "not-in-selection": "kept" };

  let reported = false;
  function reportSupport(model, details) {
    if (reported || (model !== "caret-at-click" && model !== "old-range-at-click")) return;
    reported = true;
    window.showcaseTelemetry?.support("selection update before click inside selected text", model === "caret-at-click" ? "supported" : "unsupported", details);
  }

  // Watch one target. options: { cancelMouseup(), cancelClick(), mutates, onClick(el, snapAtClick), onDone(result) }
  function watch(el, options) {
    const o = options || {};
    let snaps = {};
    let pointerType = "mouse";
    // Capture-phase listeners run before the page's own bubble listeners on the same target, so each snapshot is
    // taken before any page handler changes the selection.
    el.addEventListener("pointerdown", (e) => {
      snaps = { pointerdown: textOffsets(el) };
      pointerType = e.pointerType;
    }, true);
    el.addEventListener("mousedown", () => (snaps.mousedown = textOffsets(el)), true);
    let mouseupCanceled = false;
    el.addEventListener("mouseup", (e) => {
      snaps.mouseup = textOffsets(el);
      mouseupCanceled = !!(o.cancelMouseup && o.cancelMouseup());
      if (mouseupCanceled) e.preventDefault();
    }, true);
    el.addEventListener("click", (e) => {
      snaps.click = textOffsets(el);
      if (o.cancelClick && o.cancelClick()) e.preventDefault();
      if (o.onClick) o.onClick(el, snaps.click);
      setTimeout(() => {
        snaps.task = textOffsets(el);
        const model = classify(snaps, { mouseupCanceled, mutated: !!o.mutates, pointerType });
        reportSupport(model, { target: el.localName, pointerType });
        // Report one more task later, so page handlers that deferred their own work with setTimeout have run.
        setTimeout(() => o.onDone && o.onDone({ model, label: LABEL[model], kind: KIND[model], snaps, pointerType }));
      });
    }, true);
  }

  window.clickLab = { textOffsets, fmt, selectAll, classify, watch, LABEL, KIND };
})();
