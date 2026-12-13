// Co-located server handler for v162/performance-now-in-audioworkletglobalscope:
// serves timer-resolution/?isolated=1 with COOP/COEP so the page is cross-origin isolated
// and AudioWorkletGlobalScope.performance.now() is coarsened to 5 us instead of 100 us.
// The plain timer-resolution/ route (no query) is left to the normal static handler.

import { type FeatureServerContext, withHeaders } from "../../lib/feature-servers/http-helpers.ts";

const PAGE = "/performance-now-in-audioworkletglobalscope/timer-resolution";

export async function handleFeatureRequest(
  req: Request,
  sub: string,
  ctx?: FeatureServerContext,
): Promise<Response | null> {
  if (!ctx) return null;
  if (sub !== PAGE && sub !== PAGE + "/" && sub !== PAGE + "/index.html") return null;
  if (new URL(req.url).searchParams.get("isolated") !== "1") return null;
  const asset = await ctx.readReleaseAsset(ctx.release, sub);
  if (!asset) return null;
  return withHeaders(asset, {
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
  });
}
