// Word-frequency worker for the sandboxed-widget concept. The widget cannot construct this URL from its
// opaque origin, so the host page posts this file's text and the widget starts it from a blob: URL.
self.onmessage = (e) => {
  const counts = new Map();
  for (const w of String(e.data.text).toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []) {
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  postMessage({ type: "result", words: counts.size, top, scope: self.constructor.name, origin: self.origin });
};
postMessage({ type: "ready", origin: self.origin });
