// Helpers shared by the autofill event pages. Everything shown comes from a
// real event. Script cannot start autofill, so there is no fake fill here.

/** The event is sent to the document, so that is where the handler attribute lives. */
export const supported = "onautofill" in document;

export function announceSupport() {
  document.getElementById("support-line").textContent = supported
    ? "This browser has the autofill event."
    : "This browser does not send the autofill event. You can still autofill the form and see the older signals.";
  window.showcaseTelemetry?.support("AutofillEvent", supported ? "supported" : "flag");
  return supported;
}

export const nameOf = (field) => field.name || field.id || field.localName;

/** A row whose first cell is a header. */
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

/** Replace a table body with new rows, or prepend to it. */
export function addRow(body, values) {
  body.querySelector("[data-empty]")?.remove();
  body.prepend(row(values));
}

/** Newest-first log with milliseconds since the first line after a clear. */
export function makeLog(list) {
  let start;
  return {
    add(text) {
      start ??= performance.now();
      list.querySelector("[data-empty]")?.remove();
      const item = document.createElement("li");
      item.append(Object.assign(document.createElement("time"), { textContent: `${Math.round(performance.now() - start)} ms` }), text);
      list.prepend(item);
      while (list.children.length > 60) list.lastElementChild.remove();
    },
    clear() {
      start = undefined;
      list.innerHTML = "<li data-empty>Nothing yet.</li>";
    },
  };
}
