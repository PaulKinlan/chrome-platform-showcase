// No-prompt probe for DisplayMediaStreamOptions.audioSelection.
//
// WebIDL converts the options dictionary before getDisplayMedia() looks at
// it, and it only reads members the browser's IDL declares. So a getter on
// `audioSelection` runs in a browser that knows the member and never runs in
// one that does not. A getter on a made-up member is the control: it must
// never run. Passing video:false and audio:false makes the call reject with a
// TypeError straight after conversion, so no picker is ever shown.
//
// Measured on Chrome for Testing 158.0.8127.36, 2026-12-02: the audioSelection
// getter runs and the control does not; audioSelection:"bogus" rejects with
// "Failed to read the 'audioSelection' property ... not a valid enum value".
// With --disable-blink-features=GetDisplayMediaAudioSelection neither getter
// runs and "bogus" is ignored.
(function () {
  var CONTROL = "zzNotADisplayMediaMember";

  function md() {
    return navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function"
      ? navigator.mediaDevices
      : null;
  }

  function stopAll(stream) {
    if (stream && stream.getTracks) stream.getTracks().forEach(function (t) { t.stop(); });
  }

  // Returns { state, reads, conversionError, enumError, detail }.
  // state: "recognised" | "not-recognised" | "unavailable" | "inconclusive"
  async function probeAudioSelection() {
    var devices = md();
    if (!devices) {
      return {
        state: "unavailable",
        reads: [],
        detail: "navigator.mediaDevices.getDisplayMedia is missing (insecure context, or a browser without screen capture such as Chrome on Android, where GetDisplayMedia is experimental).",
      };
    }
    var reads = [];
    var opts = { video: false, audio: false };
    Object.defineProperty(opts, "audioSelection", {
      enumerable: true,
      get: function () { reads.push("audioSelection"); return "preferred"; },
    });
    Object.defineProperty(opts, CONTROL, {
      enumerable: true,
      get: function () { reads.push(CONTROL); return "preferred"; },
    });
    var conversionError = null;
    try {
      stopAll(await devices.getDisplayMedia(opts));
    } catch (e) {
      conversionError = e.name + ": " + e.message;
    }
    var enumError = null;
    try {
      stopAll(await devices.getDisplayMedia({ video: false, audio: false, audioSelection: "bogus" }));
    } catch (e) {
      enumError = e.name + ": " + e.message;
    }
    var sawMember = reads.indexOf("audioSelection") !== -1;
    var sawControl = reads.indexOf(CONTROL) !== -1;
    var enumRejected = !!enumError && /audioSelection/.test(enumError);
    var state;
    if (sawControl) state = "inconclusive";
    else if (sawMember && enumRejected) state = "recognised";
    else if (!sawMember && !enumRejected) state = "not-recognised";
    else state = "inconclusive";
    return { state: state, reads: reads, conversionError: conversionError, enumError: enumError, control: CONTROL };
  }

  // One-line HTML summary for the pages' probe strip.
  function describe(r) {
    if (r.state === "recognised") {
      return 'audioSelection — <span class="ok">recognised</span>. The getter ran during dictionary conversion, the control member\'s did not, and "bogus" was rejected as an invalid enum value. No picker was opened.';
    }
    if (r.state === "not-recognised") {
      return 'audioSelection — <span class="miss">not recognised</span>. The getter never ran and "bogus" was ignored, so this browser drops the hint. Enable it with <code>--enable-blink-features=GetDisplayMediaAudioSelection</code> (default on from Chrome 152).';
    }
    if (r.state === "unavailable") {
      return 'getDisplayMedia() — <span class="miss">unavailable</span>. ' + r.detail;
    }
    return 'audioSelection — <span class="miss">inconclusive</span>. reads: ' + JSON.stringify(r.reads) + '; bogus: ' + (r.enumError || "no rejection");
  }

  var cached = null;
  window.audioSelectionProbe = function () {
    if (!cached) {
      cached = probeAudioSelection().then(function (r) {
        var t = window.showcaseTelemetry;
        if (t && t.support) {
          var s = r.state === "recognised" ? "supported" : r.state === "inconclusive" ? "error" : "unsupported";
          t.support("DisplayMediaStreamOptions.audioSelection", s, { state: r.state });
        }
        return r;
      });
    }
    return cached;
  };
  window.audioSelectionProbe.describe = describe;
})();
