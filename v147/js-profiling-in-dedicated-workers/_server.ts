// Co-located feature server for v147/js-profiling-in-dedicated-workers:
// serves every page and worker script under this feature with
// `Document-Policy: js-profiling` so Profiler construction is permitted.
// Exception: files under failure-modes/no-policy/ are served WITHOUT the header,
// so the failure-modes concept can show what a worker script or frame that
// lacks the policy does.

import { type FeatureServerContext, withHeaders } from "../../lib/feature-servers/http-helpers.ts";

export async function handleFeatureRequest(
  _req: Request,
  sub: string,
  ctx?: FeatureServerContext,
): Promise<Response | null> {
  if (
    ctx &&
    (sub === "/js-profiling-in-dedicated-workers" ||
      sub.startsWith("/js-profiling-in-dedicated-workers/"))
  ) {
    const asset = await ctx.readReleaseAsset(ctx.release, sub);
    if (asset && sub.startsWith("/js-profiling-in-dedicated-workers/failure-modes/no-policy/")) {
      return asset;
    }
    if (asset) {
      return withHeaders(asset, {
        "document-policy": "js-profiling",
      });
    }
  }
  return null;
}
