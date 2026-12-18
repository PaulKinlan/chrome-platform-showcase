// Shared exact-surface probe for the v161 "Support SVG and MathML <template for> patch targets" pages (classic script,
// defines window.foreignPatch).
//
// WHATWG HTML PR #13389 ("template content namespace"): when <template for> content patching is prepared, the parser
// resolves the patch target's namespace (HTML, SVG or MathML) and parses the template's contents in that namespace.
// The probe parses real markup with Document.parseHTMLUnsafe(), which runs the HTML parser and applies <template for>
// patches synchronously (measured on Chrome 158 to 161), then reads namespaceURI off the patched nodes. It never
// guesses from the user agent string. Outcomes:
//   "target-namespace" - an SVG target receives SVG-namespace children (the shipped behaviour of this feature)
//   "rejected"         - the <template for> aimed at an SVG target stays in the DOM and the marker is untouched
//                        (the temporary HTMLPatchingOnlyHTMLTarget restriction, Chrome 161 builds)
//   "html-namespace"   - the patch applies but the children are created in the XHTML namespace, so they do not
//                        render as SVG (Chrome 158 to 160)
//   "no-patching"      - not even an HTML target is patched: <template for> is not supported here
(function () {
  const NS = {
    "http://www.w3.org/1999/xhtml": "html",
    "http://www.w3.org/2000/svg": "svg",
    "http://www.w3.org/1998/Math/MathML": "mathml",
    "http://www.w3.org/1999/xlink": "xlink",
    "http://www.w3.org/XML/1998/namespace": "xml",
    "http://www.w3.org/2000/xmlns/": "xmlns",
  };
  const hasParse = typeof Document !== "undefined" && typeof Document.parseHTMLUnsafe === "function";

  // Parse a markup string as a whole document with the HTML parser. <template for> patches are applied while parsing.
  function parse(markup) {
    if (hasParse) return Document.parseHTMLUnsafe(markup);
    return new DOMParser().parseFromString(markup, "text/html");
  }

  function short(ns) { return ns ? (NS[ns] || ns) : "none"; }

  // Flatten a subtree into rows: depth, node kind, name, namespace and namespaced attributes.
  function describe(root) {
    const rows = [];
    (function walk(node, depth) {
      for (const n of node.childNodes) {
        if (n.nodeType === 1) {
          rows.push({
            depth, kind: "element", name: n.localName, ns: short(n.namespaceURI),
            attrs: [...n.attributes].map((a) => (a.namespaceURI ? short(a.namespaceURI) + ":" : "") + a.localName + "=" + JSON.stringify(a.value)).join(" "),
          });
          walk(n.localName === "template" && n.content ? n.content : n, depth + 1);
        } else if (n.nodeType === 7) {
          rows.push({ depth, kind: "processing instruction", name: "<?" + n.target + (n.data ? " " + n.data : "") + ">", ns: "", attrs: "" });
        } else if (n.nodeType === 3) {
          if (n.data.trim()) rows.push({ depth, kind: "text", name: JSON.stringify(n.data.trim()), ns: "", attrs: "" });
        } else if (n.nodeType === 8) {
          rows.push({ depth, kind: "comment", name: "<!--" + n.data + "-->", ns: "", attrs: "" });
        }
      }
    })(root, 0);
    return rows;
  }

  // Patch a target that sits inside `wrapperOpen ... wrapperClose` with `body` and report what landed.
  // marker is <?start name=t>placeholder<?end>.
  function patchInto(targetMarkup, body, extraHead) {
    const doc = parse("<!doctype html><head>" + (extraHead || "") + "</head><body>" + targetMarkup + '<template for="t">' + body + "</template></body>");
    const target = doc.getElementById("target");
    const leftover = [...doc.querySelectorAll('template[for="t"]')];
    const markers = target ? [...target.childNodes].filter((n) => n.nodeType === 7).map((n) => n.target) : [];
    return {
      doc, target,
      applied: leftover.length === 0,
      leftover: leftover.length,
      markers,
      rows: target ? describe(target) : [],
      html: target ? target.innerHTML : "",
    };
  }

  function classify() {
    const control = patchInto('<div id="target"><?marker name="t"></div>', "<b>x</b>");
    const svg = patchInto('<svg id="target"><?marker name="t"></svg>', '<circle r="4"/>');
    const circle = svg.target && svg.target.querySelector("circle");
    let model = "unknown";
    if (!control.applied) model = "no-patching";
    else if (!svg.applied) model = "rejected";
    else if (circle && circle.namespaceURI === "http://www.w3.org/2000/svg") model = "target-namespace";
    else if (circle && circle.namespaceURI === "http://www.w3.org/1999/xhtml") model = "html-namespace";
    return { model, controlApplied: control.applied, svgApplied: svg.applied, circleNs: circle ? short(circle.namespaceURI) : "none", parser: hasParse ? "Document.parseHTMLUnsafe" : "DOMParser" };
  }

  const MODEL_TEXT = {
    "target-namespace": "SVG and MathML targets are patched in their own namespace. This browser has the feature.",
    "rejected": "The browser patches HTML targets but refuses SVG and MathML ones: the <template for> stays in the DOM. This is the temporary restriction in Chrome 161 builds (HTMLPatchingOnlyHTMLTarget) while the feature lands.",
    "html-namespace": "The browser patches SVG targets but builds the new children as HTML elements, so they do not draw. This is the pre-feature behaviour of Chrome 158 to 160.",
    "no-patching": "This browser does not apply <template for> patches at all, so neither HTML nor foreign targets change.",
    "unknown": "The probe got a result it does not recognise; the raw values are printed below.",
  };

  const result = classify();

  function renderBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.model === "target-namespace" ? "supported" : result.model === "no-patching" ? "missing" : "partial";
    line.textContent = "This browser: " + result.model + " (" + result.parser + "; HTML control patched: " + result.controlApplied + "; SVG target patched: " + result.svgApplied + "; <circle> namespace: " + result.circleNs + "). " + MODEL_TEXT[result.model];
  }

  function renderRows(tbodyId, rows) {
    const tb = document.getElementById(tbodyId);
    if (!tb) return;
    tb.replaceChildren();
    if (!rows.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 4; td.textContent = "(no child nodes)";
      tr.append(td); tb.append(tr);
      return;
    }
    for (const r of rows) {
      const tr = document.createElement("tr");
      const cells = [r.kind, " ".repeat(r.depth) + r.name, r.ns, r.attrs];
      cells.forEach((c, i) => {
        const td = document.createElement(i === 0 ? "th" : "td");
        if (i === 0) td.scope = "row";
        td.textContent = c;
        if (i === 2 && c) td.dataset.ns = c;
        tr.append(td);
      });
      tb.append(tr);
    }
  }

  function renderChecks(tbodyId, checks) {
    const tb = document.getElementById(tbodyId);
    if (!tb) return;
    tb.replaceChildren();
    for (const c of checks) {
      const tr = document.createElement("tr");
      [c.check, c.expected, c.measured].forEach((v) => { const td = document.createElement("td"); td.textContent = v; tr.append(td); });
      const td = document.createElement("td");
      td.className = c.pass ? "pass" : "fail";
      td.textContent = c.pass ? "pass" : "fail";
      tr.append(td);
      tb.append(tr);
    }
  }

  window.foreignPatch = { parse, describe, patchInto, classify, short, result, MODEL_TEXT, renderRows, renderChecks, hasParse };

  const stateMap = { "target-namespace": "supported", "rejected": "unsupported", "html-namespace": "unsupported", "no-patching": "unsupported", "unknown": "error" };
  window.showcaseTelemetry?.support("<template for> SVG/MathML patch target namespace", stateMap[result.model], result);

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderBanner);
  else renderBanner();
})();
