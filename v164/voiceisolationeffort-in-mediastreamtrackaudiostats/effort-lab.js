// Shared helpers for the v164 voiceIsolationEffort pages.
// Nothing here invents a voiceIsolationEffort value: read() reports exactly what track.stats returned.
const effortLab = (() => {
  const VALUES = [
    "voiceIsolationEffort",
    "averageVoiceIsolationEffort",
    "minimumVoiceIsolationEffort",
    "maximumVoiceIsolationEffort",
  ];

  function probe() {
    const proto = globalThis.MediaStreamTrackAudioStats?.prototype;
    return {
      stats: !!proto,
      attributes: Object.fromEntries(VALUES.map((n) => [n, !!proto && n in proto])),
      reset: !!proto && typeof proto.resetVoiceIsolationEffort === "function",
      constraint: navigator.mediaDevices?.getSupportedConstraints?.().voiceIsolation === true,
    };
  }

  function supported(p = probe()) {
    return p.reset && VALUES.every((n) => p.attributes[n]);
  }

  // Three different answers: the attribute is missing, it is null (not measured), or it is a number.
  function read(stats, name = "voiceIsolationEffort") {
    if (!stats || !(name in stats)) return { state: "missing", text: "undefined (not in this browser)" };
    const value = stats[name];
    if (value === null) return { state: "unmeasured", value, text: "null (not measured)" };
    return { state: "number", value, text: value.toFixed(2) + " (" + band(value) + ")" };
  }

  // The approximate levels in the Media Capture Extensions spec.
  function band(effort) {
    if (effort <= 0) return "no suppression";
    if (effort <= 0.3) return "light suppression";
    if (effort <= 0.6) return "moderate suppression";
    if (effort <= 0.9) return "heavy suppression";
    return "maximum suppression";
  }

  // The spec's formula. -53 dBFS and 50 dB are the constants in Chromium's voice_isolation_handler.cc.
  function effortFromPower(removedPower, referenceDb = -53, rangeDb = 50) {
    const reference = 10 ** (referenceDb / 10);
    const r = 10 * Math.log10(Math.max(removedPower, reference) / reference);
    return Math.min(1, r / rangeDb);
  }

  const toDb = (power) => 10 * Math.log10(Math.max(power, 1e-12));
  const power = (samples) => samples.reduce((sum, x) => sum + x * x, 0) / samples.length;

  function explain(error) {
    if (error.name === "NotAllowedError") return "Microphone access was refused, so there is no track to read. Allow the microphone for this site and press Start again.";
    if (error.name === "NotFoundError") return "No microphone was found on this device.";
    if (error.name === "OverconstrainedError") return "This microphone cannot meet the constraint \"" + error.constraint + "\".";
    return error.name + ": " + error.message;
  }

  function mountBanner() {
    const p = probe();
    const ok = supported(p);
    const banner = document.getElementById("support-banner");
    banner.dataset.tier = ok ? "supported" : "missing";
    document.getElementById("support-line").textContent = ok
      ? "This browser has all four attributes and resetVoiceIsolationEffort()."
      : "This browser: " + VALUES.filter((n) => p.attributes[n]).length + " of 4 attributes, resetVoiceIsolationEffort() " +
        (p.reset ? "present" : "missing") + ", voiceIsolation constraint " + (p.constraint ? "recognised" : "not recognised") + ".";
    window.showcaseTelemetry?.support("MediaStreamTrackAudioStats.voiceIsolationEffort", ok ? "supported" : "unsupported", "constraint " + p.constraint);
    return p;
  }

  function mountChecks(rows) {
    document.getElementById("checks").addEventListener("toggle", async (event) => {
      if (!event.target.open || event.target.dataset.ran) return;
      event.target.dataset.ran = "1";
      const list = await rows();
      document.getElementById("checks-body").replaceChildren(...list.map(([name, expected, measured, ok]) => row([name, expected, measured], ok)));
    });
  }

  function row(cells, ok) {
    const tr = document.createElement("tr");
    for (const text of cells) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    const td = document.createElement("td");
    td.className = ok ? "pass" : "fail";
    td.textContent = ok ? "pass" : "fail";
    tr.append(td);
    return tr;
  }

  return { VALUES, probe, supported, read, band, effortFromPower, toDb, power, explain, mountBanner, mountChecks };
})();
