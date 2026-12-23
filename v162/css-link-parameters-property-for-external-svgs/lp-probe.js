// Shared exact-surface probe for the v162 "CSS link-parameters property for External SVGs" pages (classic script,
// defines window.linkParams).
//
// Spec: CSS Linked Parameters (drafts.csswg.org/css-link-params). The page sets
//   link-parameters: none | <param()>#      param( <param-spec> [ ':' <declaration-value>? ]? )
// and an SVG loaded as an image reads a <dashed-ident> parameter with env(--name, fallback). param(color) and
// param(accent-color) set those properties on the SVG root through the SVG UA stylesheet.
//
// Chromium gates it behind the runtime flag CSSLinkParametersProperty ("experimental" on main on 2026-12-19). The
// probe asks the CSS parser about the exact property and value forms; it never reads the user agent string.
// Rendering cannot be read back from script (canvas drawImage ignores link parameters, see the matrix page), so the
// pages pair this probe with visible reference swatches.
//   "full"        - link-parameters parses, with both param(--x: v) and param(color: v)
//   "custom-only" - param(--x: v) parses but param(color: v) does not (Chrome 161 with the flag)
//   "none-only"   - only the keyword none parses (Chrome 158 with the flag: the property exists, params do not)
//   "unsupported" - the property does not parse at all
(function () {
  function supports(value) {
    try { return CSS.supports("link-parameters", value); } catch (e) { return false; }
  }

  function probe() {
    const r = {
      none: supports("none"),
      custom: supports("param(--fill: red)"),
      color: supports("param(color: red)"),
      accent: supports("param(accent-color: red)"),
      fromVar: supports("param(--fill)"),
      typed: supports("param(--fill <color>: currentcolor)"),
      urlModifier: (function () { try { return CSS.supports("background-image", 'url("a.svg" param(--fill: red))'); } catch (e) { return false; } })(),
    };
    r.model = r.custom && r.color ? "full" : r.custom ? "custom-only" : r.none ? "none-only" : "unsupported";
    return r;
  }

  // Computed value of link-parameters for an inline declaration, read from a detached-from-view fixture.
  function computed(decl) {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:absolute;inset-inline-start:-10000px;" + decl;
    document.body.append(el);
    const v = getComputedStyle(el).getPropertyValue("link-parameters");
    el.remove();
    return v;
  }

  const result = probe();

  const TEXT = {
    full: "This browser parses link-parameters with custom parameters and param(color). The swatches below should match their references.",
    "custom-only": "This browser parses param(--name: value) but not param(color: value). Custom env() parameters work; currentColor icons stay at their fallback.",
    "none-only": "This browser knows the link-parameters property but accepts only none: parameters are not implemented in this build yet.",
    unsupported: "This browser does not parse link-parameters. Every SVG below shows its env() fallback colours, which is the intended graceful degradation.",
  };

  function renderBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.model === "full" ? "supported" : result.model === "unsupported" ? "missing" : "partial";
    line.textContent = "Probe: CSS.supports('link-parameters', …) none=" + result.none + ", param(--fill: red)=" + result.custom +
      ", param(color: red)=" + result.color + ". " + TEXT[result.model];
  }

  // Report once, after load, so the telemetry collector (loaded by the server) is in place.
  window.addEventListener("load", () => {
    window.showcaseTelemetry?.support?.("CSS link-parameters", result.model === "full" ? "supported" : result.model === "unsupported" ? "unsupported" : "flag", result);
  }, { once: true });

  window.linkParams = { result, supports, computed, renderBanner, TEXT };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderBanner);
  else renderBanner();
})();
