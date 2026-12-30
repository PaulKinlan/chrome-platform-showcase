// Co-located feature server for v149/disconnect-websockets-on-bfcache-entry:
// upgrades WebSocket connections on `/disconnect-websockets-on-bfcache-entry/ws`
// with heartbeat and echo messages so demos can observe bfcache disconnect behavior.
// `?every=<ms>` sets the heartbeat interval. `/hold?ms=<n>` answers after a delay, so
// a demo can leave the page while a fetch is still running.

import { jsonResponse, randomBase64Url } from "../../lib/feature-servers/http-helpers.ts";
import { platform } from "../../lib/platform.ts";

/** Reads a whole number from the query and keeps it between the two limits. */
function numberParam(req: Request, name: string, fallback: number, min: number, max: number) {
  const value = Number(new URL(req.url).searchParams.get(name) ?? fallback);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

async function holdResponse(req: Request): Promise<Response> {
  const ms = numberParam(req, "ms", 1000, 0, 10_000);
  await new Promise((resolve) => setTimeout(resolve, ms));
  return jsonResponse({ heldFor: ms });
}

function renderWebSocketBfcacheRoute(req: Request, sub: string): Response | null {
  if (sub !== "/disconnect-websockets-on-bfcache-entry/ws") return null;
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return jsonResponse({ error: "Expected WebSocket upgrade." }, { status: 426 });
  }

  const { socket, response } = platform().upgradeWebSocket(req);
  const id = randomBase64Url(6);
  const every = numberParam(req, "every", 3000, 250, 10_000);
  let seq = 0;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  socket.onopen = () => {
    socket.send(JSON.stringify({
      type: "hello",
      id,
      at: new Date().toISOString(),
      message: "Showcase WebSocket connected.",
    }));
    heartbeat = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({ type: "heartbeat", id, seq: ++seq, at: new Date().toISOString() }),
        );
      }
    }, every);
  };
  socket.onmessage = (event) => {
    socket.send(JSON.stringify({
      type: "echo",
      id,
      at: new Date().toISOString(),
      data: event.data,
    }));
  };
  socket.onclose = () => {
    if (heartbeat !== undefined) clearInterval(heartbeat);
  };
  socket.onerror = () => {
    if (heartbeat !== undefined) clearInterval(heartbeat);
  };
  return response;
}

export function handleFeatureRequest(
  req: Request,
  sub: string,
): Response | Promise<Response> | null {
  if (sub === "/disconnect-websockets-on-bfcache-entry/hold") return holdResponse(req);
  return renderWebSocketBfcacheRoute(req, sub);
}
