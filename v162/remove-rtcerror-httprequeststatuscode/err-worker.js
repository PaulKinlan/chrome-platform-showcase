// Receives an error report from the page and describes exactly what arrived.
self.onmessage = (e) => {
  const v = e.data;
  self.postMessage({
    type: Object.prototype.toString.call(v),
    keys: v && typeof v === "object" ? Object.keys(v) : [],
    value: v,
    // RTCError is [Exposed=Window]: a worker cannot rebuild one.
    workerHasRTCError: typeof RTCError,
    workerHasDOMException: typeof DOMException,
  });
};
