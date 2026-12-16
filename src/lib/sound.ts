/** Every sound is synthesised in the browser: there are no audio files to load. */
export class SoundEngine {
  private static readonly VOLUME = 0.75;
  private static readonly MIN_TICK_GAP_MS = 36;

  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastTick = 0;
  enabled = true;

  /** Browsers allow audio only after a gesture, so this runs on the first interaction. */
  start() {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const context = new AudioContext();
    const compressor = new DynamicsCompressorNode(context, { threshold: -16, ratio: 5 });
    this.output = new GainNode(context, { gain: this.enabled ? SoundEngine.VOLUME : 0 });
    this.output.connect(compressor).connect(context.destination);
    this.noise = new AudioBuffer({ length: context.sampleRate, sampleRate: context.sampleRate });
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.context = context;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!this.context || !this.output) return;
    this.output.gain.setTargetAtTime(enabled ? SoundEngine.VOLUME : 0, this.context.currentTime, 0.02);
  }

  /** The pawl passing the detent half-way down the lever's travel. */
  detent() {
    this.hit({ frequency: 3200, q: 6, gain: 0.3, decay: 0.018 });
    this.hit({ frequency: 900, q: 3, gain: 0.22, decay: 0.05, delay: 0.012 });
  }

  /** The lever bottoming out and releasing the reel. */
  clunk() {
    this.hit({ frequency: 1900, q: 1.2, gain: 0.45, decay: 0.05 });
    this.hit({ frequency: 420, q: 2, gain: 0.85, decay: 0.14, delay: 0.035 });
    this.tone({ from: 130, to: 48, gain: 0.75, decay: 0.2, delay: 0.03 });
  }

  /** A name passing the stop on the drum. */
  tick() {
    const now = performance.now();
    if (now - this.lastTick < SoundEngine.MIN_TICK_GAP_MS) return;
    this.lastTick = now;
    this.hit({ frequency: 2600, q: 5, gain: 0.38, decay: 0.02 });
  }

  /** The reel locking into place. */
  thunk() {
    this.hit({ frequency: 300, q: 1.4, gain: 0.9, decay: 0.12 });
    this.tone({ from: 105, to: 42, gain: 0.9, decay: 0.28 });
  }

  /** A warm chord that swells under a rising bell figure. */
  fanfare() {
    const [C4, E4, G4, C5, E5, G5, C6, E6] = [261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5, 1318.5];
    [C5, E5, G5, C6, E6, G5 * 2].forEach((frequency, index) => this.bell(frequency, index * 0.11, 0.15));
    for (const frequency of [C4 / 2, C4, E4, G4, C5]) this.pad(frequency, 0.05, 2.8);
    [C6, G5, E6, C6 * 2].forEach((frequency, index) => this.bell(frequency, 1.05 + index * 0.17, 0.09));
  }

  private envelope({ gain, decay, at, attack = 0.002 }: { gain: number; decay: number; at: number; attack?: number }) {
    const node = new GainNode(this.context!, { gain: 0 });
    node.gain.setValueAtTime(0, at);
    node.gain.linearRampToValueAtTime(gain, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    node.connect(this.output!);
    return node;
  }

  private hit({ frequency, q, gain, decay, delay = 0 }: { frequency: number; q: number; gain: number; decay: number; delay?: number }) {
    if (!this.context || !this.noise) return;
    const at = this.context.currentTime + delay;
    const source = new AudioBufferSourceNode(this.context, { buffer: this.noise });
    const filter = new BiquadFilterNode(this.context, { type: "bandpass", frequency, Q: q });
    source.connect(filter).connect(this.envelope({ gain, decay, at }));
    source.start(at, Math.random() * 0.5, decay + 0.1);
  }

  private tone({ from, to = from, gain, decay, delay = 0, type = "sine" }: { from: number; to?: number; gain: number; decay: number; delay?: number; type?: OscillatorType }) {
    if (!this.context) return;
    const at = this.context.currentTime + delay;
    const oscillator = new OscillatorNode(this.context, { type, frequency: from });
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + decay);
    oscillator.connect(this.envelope({ gain, decay, at }));
    oscillator.start(at);
    oscillator.stop(at + decay + 0.1);
  }

  private bell(frequency: number, delay: number, gain: number) {
    this.tone({ from: frequency, gain, decay: 1.6, delay });
    this.tone({ from: frequency * 2.76, gain: gain * 0.35, decay: 0.45, delay });
  }

  private pad(frequency: number, delay: number, length: number) {
    if (!this.context) return;
    const at = this.context.currentTime + delay;
    const filter = new BiquadFilterNode(this.context, { type: "lowpass", frequency: 500, Q: 0.7 });
    filter.frequency.setValueAtTime(500, at);
    filter.frequency.linearRampToValueAtTime(2200, at + 0.5);
    filter.frequency.exponentialRampToValueAtTime(700, at + length);
    filter.connect(this.envelope({ gain: 0.06, decay: length, at, attack: 0.35 }));
    for (const detune of [-6, 7]) {
      const oscillator = new OscillatorNode(this.context, { type: "sawtooth", frequency, detune });
      oscillator.connect(filter);
      oscillator.start(at);
      oscillator.stop(at + length + 0.5);
    }
  }
}

export const sound = new SoundEngine();
