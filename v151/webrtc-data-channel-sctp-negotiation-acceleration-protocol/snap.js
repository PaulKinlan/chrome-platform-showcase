// Shared by the SNAP demos: read, decode and remove a=sctp-init in an SDP string.
(() => {
  const read = (sdp) => sdp.match(/^a=sctp-init:(.*)$/m)?.[1].trim() ?? null;
  const strip = (sdp) => sdp.replace(/^a=sctp-init:.*\r?\n/gm, "");

  // Decodes the fixed fields of an SCTP INIT chunk (RFC 9260, section 3.3.2).
  // Returns { error } when the value is not a usable INIT chunk.
  function decode(value) {
    let bytes;
    try {
      bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
    } catch {
      return { error: "The value is not valid base64." };
    }
    if (bytes.length < 20) return { error: `Only ${bytes.length} bytes. An INIT chunk needs at least 20.` };
    const view = new DataView(bytes.buffer);
    if (view.getUint8(0) !== 1) return { error: `Chunk type ${view.getUint8(0)} is not INIT (1).` };
    if (view.getUint16(2) > bytes.length) return { error: "The chunk says it is longer than the value." };
    const hex = (n) => "0x" + n.toString(16).padStart(8, "0");
    return {
      type: view.getUint8(0),
      flags: view.getUint8(1),
      length: view.getUint16(2),
      initiateTag: hex(view.getUint32(4)),
      receiveWindow: view.getUint32(8),
      outboundStreams: view.getUint16(12),
      inboundStreams: view.getUint16(14),
      initialTsn: hex(view.getUint32(16)),
    };
  }

  globalThis.snapSdp = { read, strip, decode };
})();
