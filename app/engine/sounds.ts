// Short, filtered bursts of noise. A key dies away quickly, a leaf rustles as it rises and falls.
import { loadSwitch, saveSwitch } from "./paper.ts";

const KEY = "folio.sounds";
const LENGTH = { turn: 0.46, fold: 0.12, stick: 0.19, key: 0.036 };
type Sound = keyof typeof LENGTH;

export class BookSounds {
  enabled = loadSwitch(KEY);
  private context?: AudioContext;

  set(on: boolean) {
    this.enabled = on;
    saveSwitch(KEY, on);
    if (on) this.play("fold");
    else if (this.context) {
      void this.context.close().catch(() => {});
      this.context = undefined;
    }
  }

  play(kind: Sound) {
    if (!this.enabled || typeof AudioContext === "undefined") return;
    try {
      const ctx = (this.context ??= new AudioContext());
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      const length = LENGTH[kind];
      const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const t = i / samples.length;
        const envelope =
          kind === "key"
            ? Math.exp(-8 * t)
            : Math.sin(t * Math.PI) * (0.6 + 0.2 * Math.cos(t * 25) + 0.1 * Math.sin(t * 143));
        samples[i] = (Math.random() * 2 - 1) * envelope * 0.15;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = kind === "key" ? 1100 : 3200;
      filter.frequency.exponentialRampToValueAtTime(
        kind === "fold" ? 4100 : 560,
        ctx.currentTime + length,
      );
      source.connect(filter).connect(ctx.destination);
      source.start();
    } catch {
      // The browser may have no audio device or have run out of contexts.
    }
  }
}
