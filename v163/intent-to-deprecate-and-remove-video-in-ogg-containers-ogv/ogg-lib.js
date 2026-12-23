// Shared code for the "Video in Ogg containers (.ogv)" pages: an Ogg demuxer, a WebM writer, and helpers that load a
// file into a media element and report what the browser really did with it. No dependencies.
(() => {
  "use strict";
  const MEDIA = "../media/";
  const CLIPS = {
    vp8: { label: "VP8 + Vorbis in Ogg (what is being removed)", src: MEDIA + "vp8-vorbis.ogv" },
    vp8Silent: { label: "VP8 only in Ogg, no audio track", src: MEDIA + "vp8-silent.ogv" },
    theora: { label: "Theora + Vorbis in Ogg (removed in Chrome 123)", src: MEDIA + "theora-vorbis.ogv" },
    webm: { label: "the same VP8 + Vorbis packets in WebM", src: MEDIA + "vp8-vorbis.webm" },
    audio: { label: "Vorbis audio in Ogg (not affected)", src: MEDIA + "vorbis.ogg" },
  };

  // ---- Ogg demuxer -------------------------------------------------------------------------------------------------

  const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

  // Split the file into logical streams, each with its packets and the granule position that closed each page.
  function readStreams(bytes) {
    const dv = view(bytes);
    const streams = new Map();
    let at = 0;
    while (at + 27 <= bytes.length) {
      if (ascii(bytes, at, 4) !== "OggS") {
        if (at === 0) throw new Error("This is not an Ogg file: it does not start with OggS.");
        at++; // resync after damage
        continue;
      }
      const flags = bytes[at + 5];
      const granule = dv.getBigInt64(at + 6, true);
      const serial = dv.getUint32(at + 14, true);
      const segments = bytes[at + 26];
      const table = bytes.subarray(at + 27, at + 27 + segments);
      let body = at + 27 + segments;
      if (!streams.has(serial)) streams.set(serial, { serial, packets: [], partial: [] });
      const s = streams.get(serial);
      if (!(flags & 1)) s.partial = [];
      let start = body;
      let lastDone = null;
      for (const lace of table) {
        body += lace;
        if (lace < 255) {
          s.partial.push(bytes.subarray(start, Math.min(body, bytes.length)));
          const data = s.partial.length === 1 ? s.partial[0] : join(s.partial);
          s.partial = [];
          lastDone = { data, granule: null, last: false };
          s.packets.push(lastDone);
          start = body;
        }
      }
      if (body > start) s.partial.push(bytes.subarray(start, Math.min(body, bytes.length)));
      if (lastDone && granule !== -1n) {
        lastDone.granule = granule;
        lastDone.last = Boolean(flags & 4);
      }
      at = body;
    }
    return [...streams.values()];
  }

  function join(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  // Name the codec from the first packet of the stream.
  function identify(s) {
    const p = s.packets[0]?.data;
    if (!p) return { kind: "unknown", codec: "empty stream" };
    const dv = view(p);
    if (p[0] === 0x4f && ascii(p, 1, 4) === "VP80") {
      return { kind: "video", codec: "vp8", width: dv.getUint16(8), height: dv.getUint16(10), fps: dv.getUint32(18) / dv.getUint32(22) };
    }
    if (p[0] === 0x80 && ascii(p, 1, 6) === "theora") {
      return { kind: "video", codec: "theora", width: dv.getUint32(13) & 0xffffff, height: dv.getUint32(16) & 0xffffff, fps: dv.getUint32(22) / dv.getUint32(26) };
    }
    if (p[0] === 1 && ascii(p, 1, 6) === "vorbis") return { kind: "audio", codec: "vorbis", channels: p[11], rate: dv.getUint32(12, true) };
    if (ascii(p, 0, 8) === "OpusHead") return { kind: "audio", codec: "opus", channels: p[9], rate: 48000, preSkip: dv.getUint16(10, true) };
    if (p[0] === 0x7f && ascii(p, 1, 4) === "FLAC") return { kind: "audio", codec: "flac" };
    if (ascii(p, 0, 5) === "Speex") return { kind: "audio", codec: "speex" };
    if (p[0] === 1 && ascii(p, 1, 5) === "video") return { kind: "video", codec: "ogm (" + ascii(p, 9, 4) + ")" };
    if (ascii(p, 0, 8) === "fishead\0") return { kind: "metadata", codec: "skeleton" };
    return { kind: "unknown", codec: "unknown" };
  }

  // Vorbis packets do not carry a duration. It follows from the block size of the packet's mode, and the mode table is
  // the last thing in the setup header, so read that header backwards (the approach FFmpeg's vorbis_parser.c uses).
  function vorbisModes(setup) {
    const total = setup.length * 8;
    const bit = (i) => (setup[setup.length - 1 - (i >> 3)] >> (7 - (i & 7))) & 1;
    const read = (at, n) => {
      let v = 0;
      for (let i = 0; i < n; i++) v = v * 2 + bit(at + i);
      return v;
    };
    let at = 0;
    while (at < total - 97 && !bit(at)) at++;
    const first = at + 1; // skip the framing bit
    let count = 0;
    let found = 0;
    for (let pos = first; pos + 97 <= total && count < 64;) {
      if (read(pos, 8) > 63 || read(pos + 8, 16) || read(pos + 24, 16)) break;
      pos += 41;
      count++;
      if (read(pos, 6) + 1 === count) found = count;
    }
    if (!found) throw new Error("Could not read the Vorbis mode table.");
    const flags = [];
    for (let i = found - 1, pos = first; i >= 0; i--, pos += 41) flags[i] = bit(pos + 40);
    return flags;
  }

  function opusSamples(p) {
    const config = p[0] >> 3;
    const frame = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
    const code = p[0] & 3;
    return frame * (code === 0 ? 1 : code === 3 ? p[1] & 63 : 2);
  }

  // Return { info, headers, frames: [{ data, time (ms), key, visible }], duration (ms) } for one stream.
  function readTrack(s) {
    const info = identify(s);
    const track = { serial: s.serial, info, headers: [], frames: [], duration: 0 };
    if (info.codec === "vp8") {
      const data = s.packets.filter((p) => p.data[0] !== 0x4f || ascii(p.data, 1, 4) !== "VP80");
      let n = 0;
      let offset = null;
      for (const p of data) {
        if (!p.data.length) continue;
        const visible = Boolean((p.data[0] >> 4) & 1);
        track.frames.push({ data: p.data, unit: n, key: !(p.data[0] & 1), visible });
        if (visible) n++;
        if (offset === null && p.granule !== null && !p.last) offset = Math.max(0, Number(p.granule >> 32n) - n);
      }
      for (const f of track.frames) f.time = (f.unit + (offset ?? 0)) * 1000 / info.fps;
      track.duration = (n + (offset ?? 0)) * 1000 / info.fps;
    } else if (info.codec === "vorbis" || info.codec === "opus") {
      const vorbis = info.codec === "vorbis";
      const headerCount = vorbis ? 3 : 2;
      track.headers = s.packets.slice(0, headerCount).map((p) => p.data);
      if (track.headers.length < headerCount) throw new Error("The " + info.codec + " headers are incomplete.");
      const modes = vorbis ? vorbisModes(track.headers[2]) : null;
      const modeMask = vorbis ? (1 << Math.ceil(Math.log2(modes.length))) - 1 : 0;
      const sizes = vorbis ? [1 << (track.headers[0][28] & 15), 1 << (track.headers[0][28] >> 4)] : null;
      let samples = 0;
      let previous = 0;
      let offset = null;
      for (const p of s.packets.slice(headerCount)) {
        if (!p.data.length) continue;
        let length;
        if (vorbis) {
          const size = sizes[modes[(p.data[0] >> 1) & modeMask]];
          length = previous ? (previous + size) / 4 : 0;
          previous = size;
        } else length = opusSamples(p.data);
        track.frames.push({ data: p.data, unit: samples, key: true, visible: true });
        samples += length;
        if (offset === null && p.granule !== null && !p.last) offset = Math.max(0, Number(p.granule) - samples);
      }
      for (const f of track.frames) f.time = (f.unit + (offset ?? 0)) * 1000 / info.rate;
      track.duration = (samples + (offset ?? 0)) * 1000 / info.rate;
    }
    return track;
  }

  function demux(buffer) {
    return readStreams(new Uint8Array(buffer)).map(readTrack);
  }

  // ---- WebM writer -------------------------------------------------------------------------------------------------

  const enc = new TextEncoder();
  const hex = (id) => Uint8Array.from(id.match(/../g), (h) => parseInt(h, 16));
  const uint = (n) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(n));
    return b;
  };
  const float = (n) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, n);
    return b;
  };
  function el(id, ...parts) {
    const body = join(parts.map((p) => typeof p === "string" ? enc.encode(p) : p));
    const size = uint(body.length);
    size[0] = 1; // 8-byte length
    return join([hex(id), size, body]);
  }
  // Vorbis keeps its three headers in CodecPrivate, joined with Xiph lacing.
  function xiphLace(packets) {
    const lace = [packets.length - 1];
    for (const p of packets.slice(0, -1)) {
      let n = p.length;
      for (; n >= 255; n -= 255) lace.push(255);
      lace.push(n);
    }
    return join([Uint8Array.from(lace), ...packets]);
  }

  const canRemux = (t) => ["vp8", "vorbis", "opus"].includes(t.info.codec);

  function toWebM(tracks) {
    const kept = tracks.filter(canRemux);
    if (!kept.length) throw new Error("No VP8, Vorbis or Opus track to copy.");
    const duration = Math.max(...kept.map((t) => t.duration));
    const entries = kept.map(({ info, headers }, i) => {
      const common = [el("D7", uint(i + 1)), el("73C5", uint(i + 1)), el("9C", uint(0)), el("83", uint(info.kind === "video" ? 1 : 2))];
      if (info.codec === "vp8") return el("AE", ...common, el("86", "V_VP8"), el("E0", el("B0", uint(info.width)), el("BA", uint(info.height))));
      const audio = el("E1", el("B5", float(info.rate)), el("9F", uint(info.channels)));
      if (info.codec === "vorbis") return el("AE", ...common, el("86", "A_VORBIS"), el("63A2", xiphLace(headers)), audio);
      return el("AE", ...common, el("86", "A_OPUS"), el("63A2", headers[0]), el("56AA", uint(Math.round(info.preSkip * 1e9 / 48000))), el("56BB", uint(80000000)), audio);
    });
    const blocks = kept.flatMap((t, i) => t.frames.map((f) => ({ ...f, ms: Math.round(f.time), track: i + 1, video: t.info.kind === "video" })));
    blocks.sort((a, b) => a.ms - b.ms || a.video - b.video);
    const hasVideo = kept.some((t) => t.info.kind === "video");
    const clusters = [];
    for (const b of blocks) {
      const c = clusters.at(-1);
      const age = c ? b.ms - c.time : 0;
      if (!c || age > 30000 || (hasVideo ? b.video && b.key : age > 5000)) clusters.push({ time: b.ms, track: b.track, blocks: [b] });
      else c.blocks.push(b);
    }
    const encoded = clusters.map((c) =>
      el("1F43B675", el("E7", uint(c.time)), ...c.blocks.map((b) => {
        const head = new Uint8Array(4);
        head[0] = 0x80 | b.track;
        new DataView(head.buffer).setInt16(1, b.ms - c.time);
        head[3] = (b.key ? 0x80 : 0) | (b.visible ? 0 : 0x08);
        return el("A3", head, b.data);
      }))
    );
    const info = el("1549A966", el("2AD7B1", uint(1000000)), el("4489", float(duration)), el("4D80", "showcase ogg-lib"), el("5741", "showcase ogg-lib"));
    const trackList = el("1654AE6B", ...entries);
    // Every integer is written in 8 bytes, so the Cues element has the same length whatever offsets it holds.
    const cues = (offsets) => el("1C53BB6B", ...clusters.map((c, i) => el("BB", el("B3", uint(c.time)), el("B7", el("F7", uint(c.track)), el("F1", uint(offsets[i]))))));
    let at = info.length + trackList.length + cues(clusters.map(() => 0)).length;
    const offsets = encoded.map((c) => (at += c.length) - c.length);
    const header = el("1A45DFA3", el("4286", uint(1)), el("42F7", uint(1)), el("42F2", uint(4)), el("42F3", uint(8)), el("4282", "webm"), el("4287", uint(2)), el("4285", uint(2)));
    return new Blob([header, el("18538067", info, trackList, cues(offsets), ...encoded)], { type: "video/webm" });
  }

  // ---- What did the media element do? ------------------------------------------------------------------------------

  // Run setSource(video), then wait for metadata or a failure. A video whose track was dropped still fires
  // loadedmetadata, so videoWidth is the only sign that it has no picture.
  function observe(video, setSource, timeout = 8000) {
    return new Promise((resolve) => {
      const done = (outcome) => {
        clearTimeout(timer);
        video.removeEventListener("loadedmetadata", onMeta);
        video.removeEventListener("error", onError, true);
        resolve({
          outcome,
          width: video.videoWidth,
          height: video.videoHeight,
          src: video.currentSrc.split("/").pop(),
          error: video.error ? "MediaError code " + video.error.code + ": " + (video.error.message || "no message") : "",
        });
      };
      const onMeta = () => done(video.videoWidth > 0 ? "video" : "audio-only");
      // An error on a <source> is only final when no candidate is left.
      const onError = (e) => {
        if (e.target === video) done("error");
        else if (e.target === video.querySelector("source:last-of-type")) done("error");
      };
      const timer = setTimeout(() => done("timeout"), timeout);
      video.addEventListener("loadedmetadata", onMeta);
      video.addEventListener("error", onError, true);
      setSource(video);
    });
  }

  // Load the sound of an Ogg file into an <audio> element. Resolves to false if the element rejects the file.
  function observeAudio(audio, buffer) {
    return new Promise((resolve) => {
      audio.addEventListener("loadeddata", () => resolve(true), { once: true });
      audio.addEventListener("error", () => resolve(false), { once: true });
      audio.src = URL.createObjectURL(new Blob([buffer]));
      audio.load();
    });
  }

  const OUTCOMES = {
    video: "Picture and sound: the video track was decoded.",
    "audio-only": "Audio only: the element loaded with no error, but videoWidth is 0, so there is no picture.",
    error: "Error: nothing in this file is playable here.",
    timeout: "No answer after 8 seconds. Check the network and try again.",
  };
  const describe = (r) => OUTCOMES[r.outcome] + (r.outcome === "video" ? " " + r.width + " by " + r.height + "." : "") + (r.error ? " " + r.error : "");

  const PROBE = 'video/ogg; codecs="vp8"';
  const probe = () => document.createElement("video").canPlayType(PROBE);

  function paintBanner() {
    const line = document.getElementById("support-line");
    if (!line) return;
    const answer = probe();
    const banner = document.getElementById("support-banner");
    banner.dataset.tier = answer ? "partial" : "missing";
    line.textContent = "canPlayType('" + PROBE + "') = \"" + answer + '". ' + (answer
      ? "This browser still accepts video in Ogg."
      : "This browser does not accept video in Ogg.");
    window.showcaseTelemetry?.support(PROBE, answer ? "supported" : "unsupported", { answer });
  }

  function renderChecks(tbodyId, rows) {
    document.getElementById(tbodyId).replaceChildren(...rows.map((r) => {
      const tr = document.createElement("tr");
      for (const text of [r.check, r.expected, r.measured, r.pass ? "pass" : "fail"]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      tr.lastElementChild.className = r.pass ? "pass" : "fail";
      return tr;
    }));
  }

  async function fetchClip(key) {
    const response = await fetch(CLIPS[key].src);
    if (!response.ok) throw new Error("The clip did not load: HTTP " + response.status + ".");
    return response.arrayBuffer();
  }

  function trackLabel({ info, frames }) {
    const parts = [info.kind, info.codec];
    if (info.width) parts.push(info.width + "x" + info.height);
    if (info.rate) parts.push(info.rate + " Hz", info.channels + " ch");
    if (frames.length) parts.push(frames.length + " packets");
    return parts.join(", ");
  }

  window.oggLab = { CLIPS, demux, toWebM, canRemux, observe, observeAudio, describe, probe, renderChecks, fetchClip, trackLabel };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintBanner);
  else paintBanner();
})();
