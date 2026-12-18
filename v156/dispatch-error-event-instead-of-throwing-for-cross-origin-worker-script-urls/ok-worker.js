// Same-origin worker used by the v156 cross-origin worker pages. Works as a classic worker, a module
// worker and a shared worker: it replies "ready", then answers {n} with the count of primes below n.
function countPrimes(n) {
  let count = 0;
  for (let i = 2; i < n; i++) {
    let prime = true;
    for (let d = 2; d * d <= i; d++) if (i % d === 0) { prime = false; break; }
    if (prime) count++;
  }
  return count;
}
function serve(port) {
  port.onmessage = (e) => port.postMessage({ type: "result", n: e.data.n, primes: countPrimes(e.data.n) });
  port.postMessage({ type: "ready", scope: self.constructor.name });
}
if (typeof SharedWorkerGlobalScope !== "undefined" && self instanceof SharedWorkerGlobalScope) {
  self.onconnect = (e) => serve(e.ports[0]);
} else {
  serve(self);
}
