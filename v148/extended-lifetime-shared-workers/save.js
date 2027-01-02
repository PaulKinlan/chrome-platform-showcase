// Loaded by the shared worker and by the framed page, so both run the same code.

// --- demo ---
// Compressing, hashing and IndexedDB all need promises or events.
// A page that is unloading does not live long enough to finish them.
async function saveDraft(key, draft) {
  const stream = new Blob([draft]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await useSaves("readwrite", (saves) => saves.put({ bytes, hash, characters: draft.length }, key));
}
// --- /demo ---

function useSaves(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("extended-lifetime-lab", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("saves");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction("saves", mode);
      const request = action(transaction.objectStore("saves"));
      transaction.oncomplete = () => {
        open.result.close();
        resolve(request.result);
      };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}
