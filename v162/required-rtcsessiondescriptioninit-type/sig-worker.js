// A tiny "signaling server" running in a dedicated worker. Each peer talks to it over
// its own MessagePort; it relays descriptions and ICE candidates to the other peer.
// mode "sdp-only" forwards only description.sdp, like a legacy server that stored the
// SDP string and nothing else. mode "whole" forwards JSON.parse(JSON.stringify(desc)).
let mode = "whole";
const ports = {};
let relayed = 0;

function relay(from, msg) {
  const to = from === "a" ? "b" : "a";
  let out = msg;
  if (msg.kind === "description") {
    out = { kind: "description", desc: mode === "sdp-only" ? { sdp: msg.desc.sdp } : JSON.parse(JSON.stringify(msg.desc)) };
  }
  relayed++;
  ports[to]?.postMessage(out);
  self.postMessage({ kind: "relayed", from, to, what: msg.kind, keys: msg.desc ? Object.keys(out.desc).join(",") : "", relayed });
}

self.onmessage = (e) => {
  if (e.data.kind === "mode") {
    mode = e.data.mode;
    return;
  }
  if (e.data.kind === "connect") {
    const { peer } = e.data;
    ports[peer] = e.ports[0];
    ports[peer].onmessage = (ev) => relay(peer, ev.data);
  }
};
