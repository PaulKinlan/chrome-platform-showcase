// Shared by glitch-stress-test and realtime-quality-lab: an AudioWorklet that
// does real work and times it, plus a sampler that reports what the audio
// thread managed. Inside process(), currentTime does not move, so the worklet
// has to use a wall clock to time itself.
const PROCESSOR = `
const now = typeof performance === "undefined" ? () => Date.now() : () => performance.now();
class LoadProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.perFrame = 0;
    this.perCall = 0;
    this.calls = 0;
    this.busy = 0;
    this.port.onmessage = ({ data }) => Object.assign(this, data);
  }
  process(_, [out]) {
    const start = now();
    const frames = out[0].length;
    let sink = 0;
    for (let i = 0; i < frames * this.perFrame + this.perCall; i++) sink += Math.sin(i);
    for (let i = 0; i < frames; i++) {
      this.phase = (this.phase + 440 / sampleRate) % 1;
      out[0][i] = Math.sin(2 * Math.PI * this.phase) * 0.1 + sink * 1e-12;
    }
    this.calls++;
    this.busy += now() - start;
    // Report about ten times a second whatever the quantum is.
    if (this.calls % Math.max(1, Math.round(sampleRate / frames / 10)) === 0) {
      this.port.postMessage({ calls: this.calls, busy: this.busy, frames });
    }
    return true;
  }
}
registerProcessor("quantum-load", LoadProcessor);
`;

globalThis.startQuantumLoad = async function startQuantumLoad(hint, work, onSample) {
  const ctx = new AudioContext({ renderSizeHint: hint });
  const url = URL.createObjectURL(new Blob([PROCESSOR], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } catch (error) {
    await ctx.close();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
  const node = new AudioWorkletNode(ctx, "quantum-load", { numberOfInputs: 0 });
  const analyser = ctx.createAnalyser();
  node.connect(analyser).connect(ctx.destination);
  node.port.postMessage(work);

  let latest = { calls: 0, busy: 0, frames: null };
  node.port.onmessage = ({ data }) => (latest = data);
  await ctx.resume();

  const read = () => ({
    wall: performance.now(),
    audio: ctx.currentTime * 1000,
    calls: latest.calls,
    busy: latest.busy,
    underruns: ctx.playbackStats?.underrunEvents ?? null,
  });
  let previous = read();
  const first = previous;
  const timer = setInterval(() => {
    const next = read();
    const wall = next.wall - previous.wall;
    onSample({
      frames: latest.frames,
      callsPerSecond: (next.calls - previous.calls) / (wall / 1000),
      // Share of real time spent inside process(). Above 100% cannot keep up.
      load: (next.busy - previous.busy) / wall,
      // 1 means the audio clock keeps pace with the wall clock.
      pace: (next.audio - previous.audio) / wall,
      underruns: next.underruns === null ? null : next.underruns - (first.underruns ?? 0),
    });
    previous = next;
  }, 1000);

  return {
    ctx,
    analyser,
    setWork: (next) => node.port.postMessage(next),
    async stop() {
      clearInterval(timer);
      node.port.onmessage = null;
      node.disconnect();
      await ctx.close();
    },
  };
};
