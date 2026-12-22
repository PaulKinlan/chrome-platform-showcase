// Co-located server handler for v151/permissions-policy-focus-without-user-activation.
//
// Serves host?policy=none|self|all: a small page sent with a real
// Permissions-Policy header, which embeds four copies of probe-frame.html and
// posts what each one could do to its parent. The header-inheritance concept
// needs it because a static page cannot send the header it wants to test.
//
// After adding this file, run `npm run gen:feature-servers` so the Workers
// registry (routes/_feature-servers.generated.ts) picks it up. Node resolves it
// dynamically in local runs.

const PATH = "/permissions-policy-focus-without-user-activation/host";
const POLICIES: Record<string, string> = { none: "()", self: "(self)", all: "*" };

function page(policy: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Host with focus-without-user-activation=${POLICIES[policy]}</title>
<link rel="stylesheet" href="/public/styles.css">
<style>
  body { margin: 0; padding: 12px; background: var(--bg-ivory); color: var(--text-black); font-size: 0.85rem; }
  iframe { inline-size: 100%; block-size: 60px; border: 1px solid var(--border-black); }
</style>
</head>
<body>
<label>Host input <input id="home"></label>
<div id="slot"></div>
<script src="probe.js"></script>
<script>
  const FRAMES = [
    { id: "same", sandbox: false },
    { id: "same-deny", sandbox: false, allow: "focus-without-user-activation 'none'" },
    { id: "boxed", sandbox: true },
    { id: "boxed-allow", sandbox: true, allow: "focus-without-user-activation" },
  ];
  addEventListener("message", async ({ data, source }) => {
    if (data?.type !== "run-host" || source !== parent) return;
    const results = {};
    try {
      for (const { id, ...options } of FRAMES) {
        results[id] = await probeFocus({
          ...options,
          base: "probe-frame.html",
          host: document.getElementById("slot"),
          startFrom: document.getElementById("home"),
        });
      }
      parent.postMessage({ type: "host-result", policy: "${policy}", results }, location.origin);
    } catch (error) {
      parent.postMessage({ type: "host-result", policy: "${policy}", error: error.message }, location.origin);
    }
  });
</script>
</body>
</html>`;
}

export function handleFeatureRequest(req: Request, sub: string): Response | null {
  if (sub !== PATH && sub !== `${PATH}/`) return null;
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const policy = new URL(req.url).searchParams.get("policy") ?? "none";
  if (!Object.hasOwn(POLICIES, policy)) {
    return new Response("policy must be none, self or all", { status: 400 });
  }
  return new Response(req.method === "HEAD" ? null : page(policy), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "permissions-policy": `focus-without-user-activation=${POLICIES[policy]}`,
    },
  });
}
