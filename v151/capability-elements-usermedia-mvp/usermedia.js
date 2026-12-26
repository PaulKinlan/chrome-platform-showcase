// Shared by the concept pages in this folder.
(function () {
  "use strict";
  const supported = typeof HTMLUserMediaElement === "function";

  function reportSupport() {
    document.getElementById("support").textContent = supported
      ? "This browser has the <usermedia> element."
      : "This browser does not have the <usermedia> element. It is on by default in Chrome 159. The getUserMedia() buttons below still work.";
    window.showcaseTelemetry?.support("HTMLUserMediaElement", supported ? "supported" : "unsupported", {});
  }

  // One sentence for a finished attempt, from either API.
  function explain(error) {
    if (error.name === "NotAllowedError") return `No access: ${error.message}.`;
    if (error.name === "NotFoundError") return "No matching camera or microphone was found.";
    return `${error.name}: ${error.message}`;
  }
  const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
  const kinds = (stream) => stream.getTracks().map((track) => track.kind).join(" and ");
  const state = async (name) => {
    try {
      return (await navigator.permissions.query({ name })).state;
    } catch {
      return "not readable";
    }
  };
  window.userMediaDemo = { supported, reportSupport, explain, stop, kinds, state };
})();
