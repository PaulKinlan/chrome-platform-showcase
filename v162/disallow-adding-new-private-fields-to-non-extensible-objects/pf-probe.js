// Shared exact-surface probe for the v162 "non-extensible applies to private" pages (classic script, defines window.privateFields).
//
// The proposal changes three abstract operations: PrivateFieldAdd, PrivateMethodOrAccessorAdd (through
// InitializeInstanceElements) and DefineField. Each now runs `? IsExtensible(O)` and throws a TypeError when it is false.
// The probe exercises exactly that: it stamps a private field, and separately a private method, onto an object that
// Object.preventExtensions() made non-extensible, using the constructor return-override trick so that the object
// being stamped is one the probe chose. Either outcome is possible:
//   "enforced" - both stamps throw TypeError (the V8 flag js_nonextensible_applies_to_private is on)
//   "legacy"   - both stamps succeed and `#x in obj` is true afterwards (the behaviour every engine shipped until now)
//   "partial"  - ordinary objects refuse, but stamping a Proxy never calls its isExtensible trap (Chrome 158 + flag)
//   "mixed"    - one throws and the other does not (would be an engine bug; reported as such)
(function () {
  function stamper(kind) {
    // Base returns whatever object it is given, so `new Sub(o)` installs Sub's private elements on o.
    class Base { constructor(o) { return o; } }
    if (kind === "field") {
      return class FieldStamp extends Base { #tag = "stamped"; static has(o) { return #tag in o; } };
    }
    if (kind === "method") {
      return class MethodStamp extends Base { #m() { return 1; } static has(o) { return #m in o; } };
    }
    if (kind === "accessor") {
      return class AccessorStamp extends Base { get #a() { return 1; } static has(o) { return #a in o; } };
    }
    throw new RangeError("unknown kind " + kind);
  }

  // Try to stamp one kind of private element onto `target`. Never throws: returns what happened.
  function stamp(kind, target) {
    const C = stamper(kind);
    try {
      new C(target);
      return { kind, outcome: "added", has: C.has(target), error: null, message: "" };
    } catch (e) {
      return { kind, outcome: "threw", has: C.has(target), error: e && e.constructor ? e.constructor.name : typeof e, message: String(e && e.message || e) };
    }
  }

  function detect() {
    const f = stamp("field", Object.preventExtensions({}));
    const m = stamp("method", Object.preventExtensions({}));
    const control = stamp("field", {});
    let model;
    if (control.outcome !== "added") model = "broken";
    else if (f.outcome === "threw" && m.outcome === "threw" && f.error === "TypeError" && m.error === "TypeError") model = "enforced";
    else if (f.outcome === "added" && m.outcome === "added" && f.has && m.has) model = "legacy";
    else model = "mixed";
    // Does the engine ask a Proxy's isExtensible trap? The spec's `? IsExtensible(O)` does.
    const traps = [];
    const px = new Proxy({}, { isExtensible(t) { traps.push("isExtensible"); return Reflect.isExtensible(t); } });
    const p = stamp("field", px);
    // Ordinary objects refuse, but the proxy's [[IsExtensible]] was never asked: the check is only partly implemented
    // (Chrome 158 with the flag). Report that instead of full enforcement.
    if (model === "enforced" && traps.length === 0) model = "partial";
    return { model, ordinaryEnforced: model === "enforced" || model === "partial", field: f, method: m, control, proxyTrapCalled: traps.length > 0, proxyOutcome: p.outcome };
  }

  const result = detect();

  function paintBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.model === "enforced" ? "supported" : "missing";
    // "partial" keeps the missing tier: the proxy half of the spec change is absent.
    line.textContent = {
      enforced: "This browser: ENFORCED. Stamping #tag onto an Object.preventExtensions() object threw " + result.field.error + ' ("' + result.field.message + '"), and so did a private method.',
      partial: "This browser: PARTIAL. Non-extensible ordinary objects refuse private fields and methods (" + result.field.error + "), but stamping a Proxy never called its isExtensible trap, so proxies over frozen targets are still stamped. Chrome 158 with the flag behaves like this; Canary 161 implements the proxy check.",
      legacy: "This browser: LEGACY behaviour. A private field and a private method were both added to a non-extensible object, and #tag in obj is true. Turn on the flag above to see the new TypeError.",
      mixed: "This browser: MIXED. Field stamp " + result.field.outcome + ", method stamp " + result.method.outcome + ". The proposal makes both throw; please report this.",
      broken: "The probe could not stamp a private field onto an ordinary extensible object (" + result.control.message + "), so it cannot tell which behaviour this browser has.",
    }[result.model];
  }

  function reportSupport() {
    const state = result.model === "enforced" ? "supported" : result.model === "legacy" ? "flag" : result.model === "partial" ? "unsupported" : "error";
    window.showcaseTelemetry?.support("PrivateFieldAdd IsExtensible check (js_nonextensible_applies_to_private)", state, {
      model: result.model, fieldError: result.field.error, methodError: result.method.error, proxyTrapCalled: result.proxyTrapCalled,
    });
  }

  function cell(tr, text, cls) {
    const td = document.createElement("td");
    td.textContent = text;
    if (cls) td.className = cls;
    tr.append(td);
    return td;
  }

  // rows: [{ check, expected, measured, pass }] ; pass null means "information only".
  function renderChecks(tbodyId, rows) {
    const body = document.getElementById(tbodyId);
    if (!body) return;
    body.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.check;
      tr.append(th);
      cell(tr, r.expected);
      cell(tr, r.measured);
      cell(tr, r.pass === null ? "info" : r.pass ? "pass" : "fail", r.pass === null ? "" : r.pass ? "pass" : "fail");
      body.append(tr);
    }
  }

  function describe(r) {
    return r.outcome === "added" ? "added (#x in obj: " + r.has + ")" : "threw " + r.error + ": " + r.message;
  }

  window.privateFields = { result, stamp, stamper, detect, renderChecks, describe };
  paintBanner();
  reportSupport();
})();
