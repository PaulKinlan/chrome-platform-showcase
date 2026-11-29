// Load-time telemetry calls. demo-telemetry.js loads with `defer`, so it runs after every inline
// <script> in a demo's body. Before the stub existed, a probe that called
// `showcaseTelemetry?.support()` or `.assert()` while the page parsed called nothing and the event
// was lost (found 2026-11-29: a page's load-time assert never reached /telemetry/demo). These
// checks pin the injected stub and the collector's replay of its queue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { injectDemoTelemetry, TELEMETRY_STUB } from "../../routes/release.ts";

const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>t</title></head>' +
  "<body><script>probe()</script></body></html>";

test("the stub is injected first in <head>, before any page script", () => {
  const out = injectDemoTelemetry(PAGE);
  const stubAt = out.indexOf("data-telemetry-stub");
  assert.ok(stubAt > out.indexOf("<head>"), "stub sits inside <head>");
  assert.ok(stubAt < out.indexOf("<meta"), "stub precedes the rest of <head>");
  assert.ok(stubAt < out.indexOf("probe()"), "stub precedes inline body scripts");
  assert.match(out, /<script src="\/public\/demo-telemetry\.js" defer><\/script>\n<\/head>/);
});

test("a page that already includes the collector still gets the stub, once", () => {
  const page = PAGE.replace(
    "</head>",
    '<script src="/public/demo-telemetry.js" defer></script></head>',
  );
  const out = injectDemoTelemetry(page);
  assert.equal(out.split("data-telemetry-stub").length, 2, "exactly one stub");
  assert.equal(out.split('src="/public/demo-telemetry.js"').length, 2, "collector not duplicated");
  assert.equal(injectDemoTelemetry(out), out, "injection is idempotent");
});

test("mentioning the path in an <option value> does not suppress the collector", () => {
  const page = PAGE.replace(
    "<body>",
    '<body><select><option value="/public/demo-telemetry.js">collector</option></select>',
  );
  const out = injectDemoTelemetry(page);
  assert.match(out, /<script src="\/public\/demo-telemetry\.js" defer><\/script>/);
  assert.match(out, /data-telemetry-stub/);
});

test("calls queued before the collector loads are replayed, and return the same values", () => {
  const posted = [];
  const window = {};
  const sandbox = {
    window,
    globalThis: window,
    crypto: { randomUUID: () => "session" },
    performance: { now: () => 0, getEntriesByType: () => [] },
    location: { pathname: "/v1/x/y/", href: "http://localhost/v1/x/y/" },
    document: {
      title: "t",
      visibilityState: "visible",
      addEventListener() {},
      referrer: "",
    },
    navigator: { userAgent: "test", sendBeacon: () => true },
    Request: { prototype: { keepalive: true } },
    // The collector keeps a native fetchLater when one exists; record each batch it schedules.
    fetchLater: (url, init) => {
      posted.push(JSON.parse(init.body));
      return { activated: false };
    },
    setTimeout: (fn) => (fn(), 1),
    clearTimeout() {},
    queueMicrotask: (fn) => fn(),
    addEventListener() {},
    AbortController,
    Blob,
    URL,
    console,
  };
  Object.assign(window, sandbox);
  vm.createContext(sandbox);

  // 1. The inline stub runs first and a demo's probe calls it during parsing.
  vm.runInContext(TELEMETRY_STUB.replace(/^<script[^>]*>|<\/script>$/g, ""), sandbox);
  assert.equal(window.showcaseTelemetry.support("Some.api", "flag", { x: 1 }), "flag");
  assert.equal(window.showcaseTelemetry.assert("probe-ran", 1), true);
  assert.equal(window.showcaseTelemetry.assert("probe-failed", 0), false);
  assert.equal(window.showcaseTelemetry._queue.length, 3);

  // 2. The deferred collector loads, replaces the stub and replays the queue.
  const source = readFileSync(new URL("../../public/demo-telemetry.js", import.meta.url), "utf8");
  try {
    vm.runInContext(source, sandbox);
  } catch (err) {
    // The collector wires browser-only observers; a sandbox without them may throw after the
    // public API is installed. The replay is what this test pins.
    if (!window.showcaseTelemetry?.support || window.showcaseTelemetry._queue) throw err;
  }
  assert.equal(window.showcaseTelemetry._queue, undefined, "queue is drained and removed");
  window.showcaseTelemetry.flush();

  // Each schedule() replaces the pending batch, so the newest one holds every queued event.
  const events = posted.at(-1)?.events ?? [];
  const kinds = events.map((e) => `${e.kind}:${e.id ?? ""}`);
  assert.ok(kinds.includes("api.support:Some.api"), kinds.join(", "));
  assert.ok(kinds.includes("assert.pass:probe-ran"), kinds.join(", "));
  assert.ok(kinds.includes("assert.fail:probe-failed"), kinds.join(", "));
});
