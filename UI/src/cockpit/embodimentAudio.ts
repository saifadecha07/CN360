export type PerceptionCue = "enter" | "leave" | "acquired" | "lost" | "warning" | "critical" | "command";

const notes: Record<PerceptionCue, readonly number[]> = {
  enter: [196, 294], leave: [247, 165], acquired: [330, 440],
  lost: [262, 175], warning: [294, 220], critical: [220, 165], command: [392],
};

/** Quiet, opt-in state cues. The browser creates audio only on user activation. */
export class EmbodimentAudio {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private bank: AudioBuffer | null = null;
  private active: AudioScheduledSourceNode[] = [];
  private lastCueAt = -Infinity;
  private level = 0;

  setVolume(level: number): void {
    this.level = level;
    if (!level && !this.context) return;
    try {
      this.context ??= new AudioContext();
      if (!this.gain) {
        this.gain = this.context.createGain();
        this.gain.connect(this.context.destination);
        const context = this.context;
        void fetch(`${import.meta.env.BASE_URL}veil/register-cues.wav`)
          .then(response => {
            if (!response.ok) throw new Error("Cue bank unavailable");
            return response.arrayBuffer();
          })
          .then(bytes => context.decodeAudioData(bytes))
          .then(buffer => { this.bank = buffer; })
          .catch(() => {}); // The oscillator cues also work offline.
      }
      this.gain.gain.value = level * 0.12;
      if (level) void this.context.resume().catch(() => {});
    } catch { /* Audio is optional on browsers without Web Audio. */ }
  }

  play(cue: PerceptionCue): void {
    const ctx = this.context;
    const gain = this.gain;
    if (!this.level || !ctx || !gain || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if ((cue === "command" || cue === "enter" || cue === "leave") && now - this.lastCueAt < 0.35) return;
    this.lastCueAt = now;
    this.clear();
    if (this.bank) {
      const voice = ctx.createBufferSource();
      voice.buffer = this.bank;
      voice.connect(gain);
      voice.start(now, Object.keys(notes).indexOf(cue) * .48, .48);
      voice.onended = () => voice.disconnect();
      this.active = [voice];
      return;
    }
    this.active = notes[cue].map((frequency, i) => {
      const start = now + i * 0.09;
      const voice = ctx.createOscillator();
      const envelope = ctx.createGain();
      voice.frequency.value = frequency;
      voice.connect(envelope).connect(gain);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(0.42, start + 0.018);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      voice.start(start);
      voice.stop(start + 0.19);
      voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
      return voice;
    });
  }

  private clear(): void {
    for (const voice of this.active) voice.stop();
    this.active = [];
  }

  dispose(): void {
    this.clear();
    void this.context?.close().catch(() => {});
  }
}
