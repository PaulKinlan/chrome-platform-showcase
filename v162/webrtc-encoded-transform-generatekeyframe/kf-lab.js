// Shared page-side code for the v162 generateKeyFrame pages (classic script, defines window.kfLab).
//
// Probe: RTCRtpScriptTransformer only exists inside a dedicated worker, so the probe starts a tiny worker and asks it
// whether RTCRtpScriptTransformer.prototype has generateKeyFrame. That is the exact member the feature adds, and the
// probe returns false on Chrome builds without the runtime flag RTCRtpScriptTransformerGenerateKeyFrame.
// Loopback: two RTCPeerConnections in this page, a canvas video track (and optionally an oscillator audio track),
// RTCRtpScriptTransforms on the video sender, the video receiver and the audio sender, all handled by kf-worker.js.
(function () {
  const WORKER_URL = new URL("./kf-worker.js", document.currentScript.src).href;

  function probe() {
    return new Promise((resolve) => {
      if (typeof RTCRtpScriptTransform === "undefined") {
        resolve({ state: "no-transform", generateKeyFrame: false, sendKeyFrameRequest: false });
        return;
      }
      const src = "postMessage({ hasTransformer: typeof RTCRtpScriptTransformer !== 'undefined', generateKeyFrame: typeof RTCRtpScriptTransformer !== 'undefined' && 'generateKeyFrame' in RTCRtpScriptTransformer.prototype, sendKeyFrameRequest: typeof RTCRtpScriptTransformer !== 'undefined' && 'sendKeyFrameRequest' in RTCRtpScriptTransformer.prototype, keyFrameRequestEvent: typeof KeyFrameRequestEvent !== 'undefined' });";
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      const w = new Worker(url);
      const done = (r) => { w.terminate(); URL.revokeObjectURL(url); resolve(r); };
      w.onmessage = (e) => done({ state: e.data.generateKeyFrame ? "supported" : e.data.hasTransformer ? "flag" : "no-transformer", ...e.data });
      w.onerror = () => done({ state: "error", generateKeyFrame: false });
      setTimeout(() => done({ state: "error", generateKeyFrame: false, timeout: true }), 3000);
    });
  }

  const ready = probe().then((r) => {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (banner && line) {
      banner.dataset.tier = r.state === "supported" ? "supported" : "missing";
      line.textContent = {
        supported: "This browser: RTCRtpScriptTransformer.prototype.generateKeyFrame exists in a dedicated worker. sendKeyFrameRequest: " + r.sendKeyFrameRequest + ", KeyFrameRequestEvent: " + r.keyFrameRequestEvent + ".",
        flag: "This browser: RTCRtpScriptTransformer exists but has no generateKeyFrame (sendKeyFrameRequest: " + r.sendKeyFrameRequest + "). Turn on the flag above; the demo still runs and shows that the method is missing.",
        "no-transform": "This browser has no RTCRtpScriptTransform, so encoded transforms cannot run here at all (Chrome shipped it in 141).",
        "no-transformer": "This browser has RTCRtpScriptTransform but no RTCRtpScriptTransformer in workers, so the probe cannot tell.",
        error: "The worker probe failed" + (r.timeout ? " (timed out)" : "") + ".",
      }[r.state];
    }
    window.showcaseTelemetry?.support("RTCRtpScriptTransformer.generateKeyFrame", r.state === "supported" ? "supported" : r.state === "flag" ? "flag" : r.state === "error" ? "error" : "unsupported", r);
    return r;
  });

  function drawLoop(canvas) {
    const ctx = canvas.getContext("2d");
    const css = getComputedStyle(document.documentElement);
    const color = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    const paper = color("--bg-paper", "white"), blue = color("--accent-blue", "blue"), ink = color("--text-black", "black");
    let i = 0;
    const id = setInterval(() => {
      i++;
      // A moving bar and a counter: enough change per frame that delta frames are not empty.
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = blue;
      ctx.fillRect((i * 6) % canvas.width, 0, 24, canvas.height);
      ctx.fillStyle = ink;
      ctx.font = "bold 40px monospace";
      ctx.fillText(String(i), 16, 56);
    }, 33);
    return () => clearInterval(id);
  }

  // Start a loopback call. Returns { worker, on(ev, fn), stop(), remoteVideo, sender, audioSender }.
  async function start(options = {}) {
    if (typeof RTCRtpScriptTransform === "undefined") throw new Error("RTCRtpScriptTransform is not available");
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const stopDraw = drawLoop(canvas);
    const stream = canvas.captureStream(30);
    const pc1 = new RTCPeerConnection();
    const pc2 = new RTCPeerConnection();
    pc1.onicecandidate = (e) => e.candidate && pc2.addIceCandidate(e.candidate).catch(() => {});
    pc2.onicecandidate = (e) => e.candidate && pc1.addIceCandidate(e.candidate).catch(() => {});
    const worker = new Worker(WORKER_URL);
    const handlers = {};
    worker.onmessage = (e) => (handlers[e.data.ev] || []).forEach((fn) => fn(e.data));
    const on = (ev, fn) => (handlers[ev] = handlers[ev] || []).push(fn);
    if (options.initMessage) worker.postMessage(options.initMessage); // before any transform exists, so it applies to the first frame

    const transceiver = pc1.addTransceiver(stream.getVideoTracks()[0], { direction: "sendonly", streams: [stream] });
    const vp8 = (RTCRtpSender.getCapabilities("video")?.codecs || []).filter((c) => /vp8/i.test(c.mimeType));
    if (vp8.length && transceiver.setCodecPreferences) transceiver.setCodecPreferences(vp8);
    transceiver.sender.transform = new RTCRtpScriptTransform(worker, { side: "send" });

    let audioSender = null, audioCtx = null;
    if (options.audio) {
      audioCtx = new AudioContext();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      gain.gain.value = 0; // silent: the track only needs to produce encoded frames
      const dst = audioCtx.createMediaStreamDestination();
      osc.connect(gain).connect(dst);
      osc.start();
      audioSender = pc1.addTrack(dst.stream.getAudioTracks()[0], stream);
      audioSender.transform = new RTCRtpScriptTransform(worker, { side: "audio" });
    }

    const remoteVideo = options.remoteVideo || document.createElement("video");
    remoteVideo.muted = true;
    remoteVideo.playsInline = true;
    pc2.ontrack = (e) => {
      if (e.track.kind !== "video") return;
      e.receiver.transform = new RTCRtpScriptTransform(worker, { side: "recv" });
      remoteVideo.srcObject = new MediaStream([e.track]);
      remoteVideo.play().catch(() => {});
    };
    function stop() {
      stopDraw();
      stream.getTracks().forEach((t) => t.stop());
      pc1.close();
      pc2.close();
      worker.terminate();
      if (audioCtx && audioCtx.state !== "closed") audioCtx.close();
    }
    try {
      await pc1.setLocalDescription();
      await pc2.setRemoteDescription(pc1.localDescription);
      await pc2.setLocalDescription();
      await pc1.setRemoteDescription(pc2.localDescription);
    } catch (err) {
      stop(); // a failed negotiation must not leave the canvas loop, track, worker or connections running
      throw err;
    }
    return { worker, on, stop, remoteVideo, sender: transceiver.sender, audioSender, pc1, pc2, track: stream.getVideoTracks()[0] };
  }

  function cell(tr, text, cls) {
    const td = document.createElement("td");
    td.textContent = text;
    if (cls) td.className = cls;
    tr.append(td);
  }

  // rows: [{ check, expected, measured, pass }] ; pass null means "information only".
  function renderChecks(tbodyId, rows) {
    const body = document.getElementById(tbodyId);
    if (!body) return;
    body.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.check;
      tr.append(th);
      cell(tr, r.expected);
      cell(tr, r.measured);
      cell(tr, r.pass === null ? "info" : r.pass ? "pass" : "fail", r.pass === null ? "" : r.pass ? "pass" : "fail");
      body.append(tr);
    }
  }

  window.kfLab = { ready, probe, start, renderChecks };
})();
