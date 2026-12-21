// Dedicated worker for the v162 generateKeyFrame pages. It receives every RTCRtpScriptTransform of the loopback call
// (options.side is "send", "recv" or "audio"), passes frames through, reports each frame's type, and runs the
// commands the page posts. Optional AES-GCM frame encryption (Web Crypto) is used by the key-rotation page.
"use strict";

const transformers = {};
const counters = { send: 0, recv: 0, audio: 0 };
const crypt = { on: false, sendKey: null, sendKeyId: 0, recvKeys: new Map(), dropped: 0, decrypted: 0 };
let report = "all"; // "all" posts every sender frame; "keys" posts only key frames

function post(msg) { self.postMessage(msg); }
function errName(e) { return (e && e.name ? e.name : "Error") + ": " + (e && e.message ? e.message : String(e)); }

// --- demo ---
// The call the feature adds: ask the sender's encoder for a key frame. Resolves just before that key frame is
// enqueued on transformer.readable; rejects with InvalidStateError, TypeError or NotFoundError.
async function generate(side, rid, label) {
  const t = transformers[side];
  if (!t) return post({ ev: "gen", label, ok: false, error: "no " + side + " transformer yet" });
  if (typeof t.generateKeyFrame !== "function") return post({ ev: "gen", label, ok: false, error: "generateKeyFrame is not a function here", missing: true });
  const t0 = performance.now();
  const frameAtCall = counters.send;
  try {
    await t.generateKeyFrame(rid);
    post({ ev: "gen", label, ok: true, ms: performance.now() - t0, frameAtCall, frameAtResolve: counters.send });
  } catch (e) {
    post({ ev: "gen", label, ok: false, error: errName(e), ms: performance.now() - t0 });
  }
}
// --- /demo ---

async function requestFromReceiver(label) {
  const t = transformers.recv;
  if (!t) return post({ ev: "skfr", label, ok: false, error: "no receiver transformer yet" });
  try {
    await t.sendKeyFrameRequest();
    post({ ev: "skfr", label, ok: true, frameAtResolve: counters.send });
  } catch (e) {
    post({ ev: "skfr", label, ok: false, error: errName(e) });
  }
}

// VP8 keeps its payload header in the clear so the packetizer can read it (10 bytes for key frames, 3 for delta),
// as the webrtc-samples end-to-end encryption sample does. Trailer: 12-byte IV + 1-byte key id.
function clearBytes(frame) { return frame.type === "key" ? 10 : 3; }

async function encryptFrame(frame) {
  const data = new Uint8Array(frame.data);
  const head = clearBytes(frame);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // Capture key and id together: a join can rotate them while encrypt() is pending.
  const key = crypt.sendKey, keyId = crypt.sendKeyId;
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data.subarray(head)));
  const out = new Uint8Array(head + body.length + 13);
  out.set(data.subarray(0, head), 0);
  out.set(body, head);
  out.set(iv, head + body.length);
  out[out.length - 1] = keyId;
  frame.data = out.buffer;
}

async function decryptFrame(frame) {
  const data = new Uint8Array(frame.data);
  const head = clearBytes(frame);
  const keyId = data[data.length - 1];
  const key = crypt.recvKeys.get(keyId);
  if (!key) return false; // this receiver does not have the key the frame was encrypted with
  const iv = data.subarray(data.length - 13, data.length - 1);
  try {
    const body = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data.subarray(head, data.length - 13)));
    const out = new Uint8Array(head + body.length);
    out.set(data.subarray(0, head), 0);
    out.set(body, head);
    frame.data = out.buffer;
    return true;
  } catch {
    return false;
  }
}

// Does this build implement the receiving half of the spec's keyframerequest flow? Probed on the interface, not on
// an instance: assigning t.onkeyframerequest creates an expando, after which `"onkeyframerequest" in t` is always
// true. Chromium's rtc_rtp_script_transformer.idl (main, 2026-12-21) has no onkeyframerequest and does not inherit
// EventTarget (TODO crbug.com/354881878).
function keyFrameRequestSurface() {
  const proto = typeof RTCRtpScriptTransformer === "function" ? RTCRtpScriptTransformer.prototype : null;
  return {
    onkeyframerequestOnPrototype: Boolean(proto && "onkeyframerequest" in proto),
    transformerIsEventTarget: Boolean(proto && proto instanceof EventTarget),
    keyFrameRequestEvent: typeof KeyFrameRequestEvent === "function",
  };
}

self.onrtctransform = (event) => {
  const t = event.transformer;
  const side = (t.options && t.options.side) || "send";
  transformers[side] = t;
  t.onkeyframerequest = (e) => post({ ev: "keyframerequest", side, rid: e.rid ?? null, frame: counters.send });
  t.readable.pipeThrough(new TransformStream({
    async transform(frame, controller) {
      counters[side]++;
      if (side === "send") {
        if (crypt.on && !crypt.sendKey) return; // key not ready yet: drop rather than leak a clear frame
        if (crypt.on) await encryptFrame(frame);
        if (report === "all" || frame.type === "key") {
          post({ ev: "frame", side, n: counters.send, type: frame.type, bytes: frame.data.byteLength, keyId: crypt.on ? crypt.sendKeyId : null, t: performance.now() });
        }
      }
      if (side === "recv" && crypt.on) {
        const ok = await decryptFrame(frame);
        if (!ok) {
          crypt.dropped++;
          if (crypt.dropped % 15 === 1) post({ ev: "drop", dropped: crypt.dropped, type: frame.type });
          return; // never hand an undecryptable frame to the decoder
        }
        crypt.decrypted++;
        if (frame.type === "key" || crypt.decrypted === 1) post({ ev: "decrypted", type: frame.type, decrypted: crypt.decrypted, t: performance.now() });
      }
      controller.enqueue(frame);
    },
  })).pipeTo(t.writable).catch((e) => post({ ev: "pipe-error", side, error: errName(e) }));
  post({ ev: "ready", side, hasGenerateKeyFrame: typeof t.generateKeyFrame === "function", hasSendKeyFrameRequest: typeof t.sendKeyFrameRequest === "function", ...keyFrameRequestSurface() });
};

async function newKey() {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, ["encrypt", "decrypt"]);
}

self.onmessage = async (event) => {
  const m = event.data || {};
  if (m.cmd === "gen") return generate(m.side || "send", m.rid, m.label || "gen");
  if (m.cmd === "skfr") return requestFromReceiver(m.label || "skfr");
  if (m.cmd === "surface") return post({ ev: "surface", label: m.label || "surface", ...keyFrameRequestSurface() });
  if (m.cmd === "gen-twice") {
    // Both calls in this one task, before either is awaited.
    generate("send", undefined, m.labels[0]);
    generate("send", undefined, m.labels[1]);
    return;
  }
  if (m.cmd === "report") { report = m.mode; return; }
  if (m.cmd === "crypto-start") {
    // Sender encrypts with key 1; the receiver has no key yet (a late joiner).
    crypt.on = true; // set before the await: until the key exists, sender frames are dropped, never sent in the clear
    crypt.sendKey = null;
    crypt.recvKeys.clear();
    crypt.dropped = crypt.decrypted = 0;
    crypt.sendKey = await newKey();
    crypt.sendKeyId = 1;
    return post({ ev: "crypto", state: "sender encrypting with key 1, receiver has no key" });
  }
  if (m.cmd === "join") {
    // Rotate: the sender switches to a fresh key and the joining receiver gets only that key.
    const key = await newKey();
    crypt.sendKeyId = (crypt.sendKeyId % 250) + 1;
    crypt.recvKeys.set(crypt.sendKeyId, key);
    crypt.sendKey = key;
    crypt.decrypted = 0;
    const tJoin = performance.now();
    post({ ev: "joined", keyId: crypt.sendKeyId, t: tJoin, strategy: m.strategy });
    if (m.strategy === "generate") generate("send", undefined, "rotation");
    if (m.strategy === "request") requestFromReceiver("rotation");
    return;
  }
};
