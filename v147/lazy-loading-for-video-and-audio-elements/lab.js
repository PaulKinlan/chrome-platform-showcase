// Added to the helpers of the Chrome 148 folder, which also has the real
// media files: a 104 kB video and a 10 kB tone.
import { setOff, supported } from "/v148/lazy-loading-for-video-and-audio-elements/lab.js";
export * from "/v148/lazy-loading-for-video-and-audio-elements/lab.js";

/** How far away Chrome starts to load, in pixels, for each connection class. Measured on 159 and 162. */
export const DISTANCE = { "4g": 1250, "3g": 2500, "2g": 6000, "slow-2g": 8000 };

/** A word that is not a valid value must count as "eager". */
export function invalidValue(kind) {
  const el = document.createElement(kind);
  el.setAttribute("loading", "not-a-mode");
  return { property: el.loading, attribute: el.getAttribute("loading") };
}

export function wireInvalidButton(button, output) {
  button.addEventListener("click", () => {
    const answers = ["video", "audio"].map((kind) => [kind, invalidValue(kind)]);
    output.textContent = supported
      ? answers.map(([kind, { property, attribute }]) => `${kind}: loading="${attribute}" is read as "${property}"`).join(". ") + ". A typing mistake means that the file loads at once."
      : "This browser does not know the attribute on video and audio, so every value is ignored.";
    if (supported) window.showcaseTelemetry?.assert("invalid-value-is-eager", answers.every(([, answer]) => answer.property === "eager"), {});
  });
}

/** Runs one long action with its buttons switched off. */
export function busy(buttons, action) {
  return async () => {
    setOff(true, ...buttons);
    try {
      await action();
    } finally {
      setOff(false, ...buttons);
    }
  };
}
