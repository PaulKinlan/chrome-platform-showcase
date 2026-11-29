import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { channelTone, renderSiteFooter, renderSiteHeader } from "../../routes/pages/layout.ts";
import { handleLlmsRoute, renderLlmsTxt } from "../../routes/llms.ts";
import { renderIndex } from "../../routes/pages/home.ts";

describe("shared site shell chrome", () => {
  it("renders a skip link, brand link, and marks the active nav item", () => {
    const html = renderSiteHeader("experiments");
    assert.ok(html.includes('href="#main-content"'));
    assert.ok(html.includes('class="site-brand"'));
    assert.ok(
      html.includes(
        'class="site-nav-link is-active" href="/experiments/" aria-current="page">Experiments</a>',
      ),
    );
    assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
  });

  it("renders the editorial colophon footer with key navigation links and Observatory siblings", () => {
    const html = renderSiteFooter();
    assert.ok(html.includes('class="byline site-footer"'));
    assert.ok(html.includes("Paul Kinlan"));
    assert.ok(html.includes('href="/features"'));
    assert.ok(html.includes('href="/conformance/run-all/"'));
    assert.ok(html.includes('href="/llms.txt"'));
    assert.ok(html.includes('href="https://chromestatuslite.com"'));
    assert.ok(html.includes('href="https://timetostable.com"'));
    assert.ok(html.includes('href="https://iwanttouse.com"'));
    assert.ok(html.includes('href="https://gendn.dev"'));
  });

  it("renders /llms.txt with key showcase routes and Observatory siblings", async () => {
    const res = handleLlmsRoute(new Request("https://chrome-platform-showcase.com/llms.txt"));
    assert.ok(res !== null);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    const body = await res.text();
    assert.ok(body.startsWith("# Chrome Platform Showcase\n"));
    assert.ok(body.includes("https://chrome-platform-showcase.com/features"));
    assert.ok(body.includes("https://chromestatuslite.com"));
    assert.ok(body.includes("https://timetostable.com"));
    assert.ok(body.includes("https://iwanttouse.com"));
    assert.ok(body.includes("https://gendn.dev"));
    assert.ok(renderLlmsTxt("http://localhost:3000").includes("http://localhost:3000/features"));
  });

  it("renders homepage colophon with all four Observatory siblings", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("{}", { status: 404 });
    try {
      const html = await renderIndex({
        dev: { mstone: 161, version: "161", branch_point: "", stable_date: "2027-01-19" },
        beta: { mstone: 160, version: "160", branch_point: "", stable_date: "2027-01-05" },
        stable: { mstone: 159, version: "159", branch_point: "", stable_date: "2026-12-08" },
      });
      assert.ok(html.includes('<div class="colophon-box">'));
      assert.ok(html.includes("https://chromestatuslite.com"));
      assert.ok(html.includes("https://timetostable.com"));
      assert.ok(html.includes("https://iwanttouse.com"));
      assert.ok(html.includes("https://gendn.dev"));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("maps Chrome release channel labels to semantic tone tokens", () => {
    assert.equal(channelTone("Dev"), "dev");
    assert.equal(channelTone("Upcoming"), "dev");
    assert.equal(channelTone("Beta"), "beta");
    assert.equal(channelTone("Rolling out"), "rolling");
    assert.equal(channelTone("Stable (rolling out)"), "rolling");
    assert.equal(channelTone("Stable (live)"), "stable");
    assert.equal(channelTone("Stable"), "stable");
    assert.equal(channelTone("Archive"), "archive");
    assert.equal(channelTone("Released"), "archive");
  });
});
