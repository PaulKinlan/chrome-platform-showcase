// Co-located feature server for v149/disconnect-websockets-on-bfcache-entry:
// upgrades WebSocket connections on `/disconnect-websockets-on-bfcache-entry/ws`
// with heartbeat and echo messages so demos can observe bfcache disconnect behavior.
// `?every=<ms>` sets the heartbeat interval. `/hold?ms=<n>` answers after a delay, so
// a demo can leave the page while a fetch is still running.

import {
  clampNumber,
  jsonResponse,
  randomBase64Url,
} from "../../lib/feature-servers/http-helpers.ts";
import { platform } from "../../lib/platform.ts";

/** Longest time one request may be held. The state audit page asks for 800 ms. */
const MAX_HOLD_MS = 1000;

const param = (req: Request, name: string) => new URL(req.url).searchParams.get(name);

async function holdResponse(req: Request): Promise<Response> {
  if (req.method !== "GET") {
    return jsonResponse({ error: "Use GET." }, { status: 405, headers: { allow: "GET" } });
  }
  const ms = clampNumber(param(req, "ms"), 0, MAX_HOLD_MS, 800);
  // Stop waiting when the client goes away.
  await new Promise<void>((resolve) => {
    if (req.signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    req.signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
  return jsonResponse({ heldFor: ms });
}

function renderWebSocketBfcacheRoute(req: Request, sub: string): Response | null {
  if (sub !== "/disconnect-websockets-on-bfcache-entry/ws") return null;
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return jsonResponse({ error: "Expected WebSocket upgrade." }, { status: 426 });
  }

  const { socket, response } = platform().upgradeWebSocket(req);
  const id = randomBase64Url(6);
  const every = clampNumber(param(req, "every"), 500, 10_000, 3000);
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
