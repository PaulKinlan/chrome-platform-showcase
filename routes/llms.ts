function safeOrigin(url: URL): string {
  if ((url.protocol === "http:" || url.protocol === "https:") && url.origin !== "null") {
    return url.origin;
  }
  return "https://chrome-platform-showcase.com";
}

export function renderLlmsTxt(origin: string): string {
  const link = (path: string) => `${origin}${path}`;
  return [
    "# Chrome Platform Showcase",
    "",
    "> Interactive demos, boundary stress tests, cross-API compositions, friction notes, and live browser conformance probes for Chrome web platform features.",
    "",
    "## Key Routes",
    "",
    `- [Release Hub](${
      link("/")
    }): Active Chrome Dev, Beta, and Stable channels plus archived milestones.`,
    `- [Feature Catalogue](${
      link("/features")
    }): Searchable, filterable table of all deduplicated Chrome platform features and live compatibility probes.`,
    `- [Categories](${link("/categories/")}): Browse demos by web platform domain.`,
    `- [Experiments](${
      link("/experiments/")
    }): Canonical starters, stress tests, and cross-API compositions.`,
    `- [Friction Ledger](${link("/friction/")}): Measured browser bugs, spec gaps, and API limits.`,
    `- [Critiques](${
      link("/critiques/")
    }): Rubric reviews and open follow-up questions per concept.`,
    `- [Conformance Probes](${
      link("/conformance/run-all/")
    }): Live spec-vs-implementation assertions executed in the browser.`,
    "",
    "## Web Platform Observatory",
    "",
    "- [ChromeStatusLite](https://chromestatuslite.com): Fast, zero-JavaScript reader over Chrome Platform Status releases and deprecations.",
    "- [Time to Stable](https://timetostable.com): Empirical cross-browser time-to-stable timelines and Baseline convergence data.",
    "- [iwanttouse.com](https://iwanttouse.com): Cross-browser feature support and Baseline availability lookup.",
    "- [gendn](https://gendn.dev): Generated API reference documentation for Chrome features not yet on MDN.",
    "",
  ].join("\n");
}

export function handleLlmsRoute(req: Request): Response | null {
  const url = new URL(req.url);
  if (url.pathname !== "/llms.txt") return null;

  return new Response(renderLlmsTxt(safeOrigin(url)), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
