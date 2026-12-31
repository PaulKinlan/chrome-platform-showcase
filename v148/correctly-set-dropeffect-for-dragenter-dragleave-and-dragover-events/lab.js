// Helpers shared by the dropEffect pages. Nothing here computes an expected
// value: every value shown comes from a real drag event.

/** The values effectAllowed can have. "uninitialized" means the source never set it. */
export const EFFECTS = ["copy", "move", "link", "copyMove", "copyLink", "linkMove", "all", "uninitialized", "none"];

/** Fill a <select> with every effectAllowed value. */
export function fillEffects(select, selected = "copyMove") {
  for (const value of EFFECTS) select.add(new Option(value, value, value === selected, value === selected));
}

/** Make an element draggable with the effectAllowed value returned by getEffect(). */
export function makeSource(element, getEffect, { onStart, onEnd } = {}) {
  element.draggable = true;
  element.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData("text/plain", element.dataset.name ?? element.textContent.trim());
    const effect = getEffect();
    if (effect !== "uninitialized") event.dataTransfer.effectAllowed = effect;
    element.classList.add("dragging");
    onStart?.(event);
  });
  element.addEventListener("dragend", (event) => {
    element.classList.remove("dragging");
    onEnd?.(event);
  });
}

let reported = false;
/**
 * The default can only be seen in a real drag. A trusted dragenter whose source
 * allows something, but which reports "none", comes from a browser without it.
 */
export function noteSupport(event, value) {
  if (reported || !event.isTrusted || event.type !== "dragenter") return;
  if (event.dataTransfer.effectAllowed === "none") return;
  reported = true;
  const supported = value !== "none";
  document.getElementById("support-line").textContent = supported
    ? `This browser sets a default: dragenter reported "${value}" before any script changed it.`
    : 'This browser reported "none" on dragenter although the source allows a drop, so it does not set the default.';
  window.showcaseTelemetry?.support("DataTransfer.dropEffect default", supported ? "supported" : "unsupported");
}

/**
 * Call report(record) for each drag event on a zone, before the page's own
 * handler changes dropEffect. Repeated dragover events are counted, not repeated.
 */
export function watch(zone, report) {
  let last;
  for (const type of ["dragenter", "dragover", "dragleave", "drop"]) {
    zone.addEventListener(type, (event) => {
      const value = event.dataTransfer.dropEffect;
      noteSupport(event, value);
      const record = { type, value, scripted: !event.isTrusted, allowed: event.dataTransfer.effectAllowed, related: event.relatedTarget, count: 1 };
      if (type === "dragover" && last?.type === type && last.value === value && last.scripted === !event.isTrusted) {
        last.count++;
        report(last, true);
        return;
      }
      last = record;
      report(record, false);
    }, { capture: true });
  }
}

/** A log of drag events, newest first. */
export function logTo(list, limit = 40) {
  return (name, record, repeated) => {
    const text = `${record.scripted ? "[script] " : ""}${name}: ${record.type}${record.count > 1 ? ` ×${record.count}` : ""} → "${record.value}"`;
    if (repeated) {
      list.firstElementChild.textContent = text;
      return;
    }
    list.querySelector("[data-empty]")?.remove();
    list.prepend(Object.assign(document.createElement("li"), { textContent: text }));
    while (list.children.length > limit) list.lastElementChild.remove();
  };
}

/** One table row; the first value becomes the row header. */
export function row(values) {
  const tr = document.createElement("tr");
  values.forEach((value, index) => {
    const cell = document.createElement(index ? "td" : "th");
    if (!index) cell.scope = "row";
    else cell.className = "mono";
    cell.textContent = value;
    tr.append(cell);
  });
  return tr;
}

/** What a real drag reports on dragenter. Recorded in Chrome 159; 148 and 162 were the same. */
export const REAL_DEFAULTS = { copy: "copy", move: "move", link: "link", copyMove: "move", copyLink: "copy", linkMove: "move", all: "copy", uninitialized: "copy", none: "none" };

/**
 * The path for keyboards, switches and anyone who cannot drag. It sends the
 * same events to the same handlers, but from script, so the browser takes no
 * part: it sets no default, and it ignores any value a handler sets.
 * Handlers can tell the two apart with event.isTrusted.
 */
export function scriptDrag(source, zone, { child, setData } = {}) {
  const dataTransfer = new DataTransfer();
  setData?.(dataTransfer);
  const send = (target, type, relatedTarget = null) => {
    const cancelable = type !== "dragleave" && type !== "dragend";
    const event = new DragEvent(type, { bubbles: true, composed: true, cancelable, dataTransfer, relatedTarget });
    return !target.dispatchEvent(event); // true when a handler called preventDefault()
  };
  if (source) send(source, "dragstart");
  send(zone, "dragenter");
  let accepted = send(zone, "dragover");
  if (child) {
    send(child, "dragenter", zone);
    send(zone, "dragleave", child);
    send(zone, "dragleave");
    send(zone, "dragenter");
    accepted = send(zone, "dragover");
  }
  send(zone, accepted ? "drop" : "dragleave");
  if (source) send(source, "dragend");
  return { accepted, dropEffect: dataTransfer.dropEffect };
}
