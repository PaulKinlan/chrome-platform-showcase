// Helpers shared by the degradation preference pages. Every call is a real
// WebRTC call from this page to itself, and every number comes from getStats().
import { wait } from "/v148/container-timing/lab.js";
export { row, setOff, wait } from "/v148/container-timing/lab.js";

export const NEW = "maintain-framerate-and-resolution";
export const PREFERENCES = ["maintain-framerate", "maintain-resolution", "balanced", NEW];

/** Sets a preference on a sender, then reads it back. Returns false when the browser refuses or ignores it. */
export async function accepts(value) {
  if (typeof RTCPeerConnection === "undefined") return false;
  const pc = new RTCPeerConnection();
  try {
    const { sender } = pc.addTransceiver("video");
    const parameters = sender.getParameters();
    parameters.degradationPreference = value;
    await sender.setParameters(parameters);
    return sender.getParameters().degradationPreference === value;
  } catch {
    return false;
  } finally {
    pc.close();
  }
}

/** Says what this browser can do, and records it once for telemetry. */
export async function announceSupport() {
  const supported = await accepts(NEW);
  document.getElementById("support-line").textContent = supported
    ? "This browser accepts the new value."
    : typeof RTCPeerConnection === "undefined"
    ? "This browser has no WebRTC, so this page cannot make a call."
    : "This browser does not accept the new value. The older values may still work.";
  window.showcaseTelemetry?.support(`RTCDegradationPreference ${NEW}`, supported ? "supported" : "unsupported");
  return supported;
}

/** A moving picture with small text, drawn 30 times a second until stop() is called. */
function scene(width, height) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  const unit = height / 360;
  let frame = 0;
  const draw = () => {
    frame++;
    for (let i = 0; i < 90; i++) {
      context.fillStyle = `hsl(${(i * 47 + frame * 3) % 360} 55% ${35 + (i % 40)}%)`;
      context.fillRect(((i * 97 + frame * 5) % 720 - 40) * unit, ((i * 61 + frame * 2) % 400 - 20) * unit, 46 * unit, 30 * unit);
    }
    context.fillStyle = "white";
    context.fillRect(150 * unit, 130 * unit, 340 * unit, 100 * unit);
    context.fillStyle = "black";
    context.font = `bold ${30 * unit}px sans-serif`;
    context.fillText(`Frame ${frame}`, 170 * unit, 172 * unit);
    context.font = `${14 * unit}px sans-serif`;
    context.fillText("Small text: 0123456789 The quick brown fox", 170 * unit, 206 * unit);
  };
  draw();
  const timer = setInterval(draw, 1000 / 30);
  const stream = canvas.captureStream(30);
  return {
    track: () => stream.getVideoTracks()[0].clone(),
    stop() {
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
    },
  };
}

let shared = null;
let users = 0;

/**
 * Starts a call from this page to itself.
 * kbps limits the encoder, which has the same effect on it as a slow network.
 */
export async function startCall({ preference, kbps = 300, hint = "", scale = 1, maxFramerate, width = 640, height = 360, video = document.createElement("video") } = {}) {
  shared ??= scene(width, height);
  users++;
  const track = shared.track();
  if (hint) track.contentHint = hint;
  const near = new RTCPeerConnection();
  const far = new RTCPeerConnection();
  near.onicecandidate = ({ candidate }) => candidate && far.addIceCandidate(candidate).catch(() => {});
  far.onicecandidate = ({ candidate }) => candidate && near.addIceCandidate(candidate).catch(() => {});
  Object.assign(video, { muted: true, playsInline: true });
  far.ontrack = (event) => {
    video.srcObject = new MediaStream([event.track]);
    video.play().catch(() => {});
  };
  const { sender } = near.addTransceiver(track, { direction: "sendonly" });

  let last = null;
  const call = {
    sender,
    video,
    stopped: false,
    /** Changes the limits of the running call. */
    async set(change) {
      const parameters = sender.getParameters();
      const [encoding] = parameters.encodings;
      if (change.preference) parameters.degradationPreference = change.preference;
      if (change.kbps) encoding.maxBitrate = change.kbps * 1000;
      if (change.scale) encoding.scaleResolutionDownBy = change.scale;
      if (change.maxFramerate) encoding.maxFramerate = change.maxFramerate;
      await sender.setParameters(parameters);
    },
    /** What was sent since the last read: size, frames per second, and how coarse the picture is. */
    async read() {
      const stats = await sender.getStats();
      const now = [...stats.values()].find((entry) => entry.type === "outbound-rtp");
      const before = last ?? now;
      last = now;
      const frames = now.framesEncoded - before.framesEncoded;
      const seconds = (now.timestamp - before.timestamp) / 1000;
      return {
        width: now.frameWidth ?? 0,
        height: now.frameHeight ?? 0,
        fps: seconds ? Math.round(frames / seconds) : 0,
        qp: frames ? Math.round((now.qpSum - before.qpSum) / frames) : null,
        kbps: seconds ? Math.round(((now.bytesSent - before.bytesSent) * 8) / 1000 / seconds) : 0,
        reason: now.qualityLimitationReason ?? "not reported",
        codec: stats.get(now.codecId)?.mimeType.replace("video/", "") ?? "unknown",
      };
    },
    stop() {
      call.stopped = true;
      if (near.signalingState === "closed") return;
      near.close();
      far.close();
      track.stop();
      video.srcObject = null;
      if (--users === 0) {
        shared.stop();
        shared = null;
      }
    },
  };

  try {
    await near.setLocalDescription();
    await far.setRemoteDescription(near.localDescription);
    await far.setLocalDescription();
    await near.setRemoteDescription(far.localDescription);
    await call.set({ preference, kbps, scale, maxFramerate });
    await call.read();
  } catch (error) {
    call.stop();
    throw error;
  }
  return call;
}

/** Lets a call settle, then measures it. */
export async function settle(calls, { settleFor = 5000, measureFor = 3000 } = {}) {
  await wait(settleFor);
  await Promise.all(calls.map((call) => call.read()));
  await wait(measureFor);
  return Promise.all(calls.map((call) => call.read()));
}

/** Reads a running call every second. Stops it after a minute, or when the page is hidden. */
export async function follow(call, tick, seconds = 60) {
  for (let second = 1; second <= seconds && !call.stopped; second++) {
    await wait(1000);
    if (call.stopped || document.hidden) break;
    tick(await call.read(), second);
  }
  call.stop();
}

/** A still of the last picture that arrived, so that it stays on the page after the call. */
export function still(video, label) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", label);
  if (video.videoWidth) canvas.getContext("2d").drawImage(video, 0, 0, 640, 360);
  return canvas;
}

/** A call that could not start, in words. */
export const failure = (error) => `The call could not start: ${error.name}. ${error.message}`;

export const size = ({ width, height }) => (width ? `${width} × ${height}` : "nothing sent");
export const coarse = ({ qp }) => (qp === null ? "no frames" : `${qp}`);

addEventListener("pagehide", () => {
  shared?.stop();
});
