import type { Simulation } from "./simulation.ts";

type Cue = "click" | "countdown" | "go" | "impact" | "finish";
const files: Cue[] = ["click", "countdown", "go", "impact", "finish"];

/** CC0 event cues plus nonmusical procedural combustion, wind and tyre friction. */
export class RaceAudio {
  enabled = true;
  status: "idle" | "loading" | "ready" | "unavailable" = "idle";
  onChange = () => {};
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<Cue, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private previousPhase = "";
  private previousCount = -1;
  private previousImpacts = 0;
  private previousBest: number | null = null;
  private lastImpact = -1;
  private engine: AudioBufferSourceNode | null = null;
  private engineGain: GainNode | null = null;
  private bikeEngine: AudioBufferSourceNode | null = null;
  private bikeGain: GainNode | null = null;
  private bikeFilter: BiquadFilterNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private skidGain: GainNode | null = null;
  private shiftUntil = 0;
  private lastGear = 0;
  private lastCrash = 0;
  engineRpm = 2800;
  engineGear = 0;

  constructor() {
    try {
      this.enabled = localStorage.getItem("apex-sound-v1") !== "off";
    } catch {
      /* Storage is optional. */
    }
  }

  unlock(): Promise<void> {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.master = this.context.createGain();
        this.master.gain.value = this.enabled ? 0.28 : 0;
        this.master.connect(this.context.destination);
        this.buildEngine();
      }
      // Called directly in a real pointer/key event, before awaiting network loads.
      void this.context.resume().catch(() => {});
      if (!this.loading) {
        this.status = "loading";
        this.loading = Promise.all(
          files.map(async (cue) => {
            const response = await fetch(
              `${import.meta.env.BASE_URL}audio/${cue}.wav`,
            );
            if (!response.ok) throw new Error("Sound file unavailable");
            const buffer = await this.context!.decodeAudioData(
              await response.arrayBuffer(),
            );
            this.buffers.set(cue, buffer);
          }),
        )
          .then(() => {
            this.status = "ready";
            this.onChange();
          })
          .catch(() => {
            this.status = "unavailable";
            this.onChange();
          });
      }
      return this.loading;
    } catch {
      this.status = "unavailable";
      this.onChange();
      return Promise.resolve();
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.context && this.master)
      this.master.gain.setTargetAtTime(
        enabled ? 0.28 : 0,
        this.context.currentTime,
        0.02,
      );
    if (!enabled) this.stop();
    try {
      localStorage.setItem("apex-sound-v1", enabled ? "on" : "off");
    } catch {
      /* Still works without persistence. */
    }
    this.onChange();
  }

  play(cue: Cue, volume = 1) {
    const ctx = this.context,
      buffer = this.buffers.get(cue);
    if (
      !this.enabled ||
      !ctx ||
      ctx.state !== "running" ||
      !buffer ||
      !this.master
    )
      return;
    const source = ctx.createBufferSource(),
      gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(this.master);
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  stop() {
    if (this.context)
      for (const gain of [
        this.engineGain,
        this.bikeGain,
        this.windGain,
        this.skidGain,
      ])
        gain?.gain.setTargetAtTime(0, this.context.currentTime, 0.012);
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        /* Already ended. */
      }
    }
    this.sources.clear();
  }

  update(sim: Simulation) {
    if (sim.player.crashCount > this.lastCrash) {
      this.lastCrash = sim.player.crashCount;
      if (sim.player.fire) this.explosion();
    }
    if (sim.phase === "countdown") this.lastCrash = 0;
    const phase = sim.phase;
    if (phase !== this.previousPhase) {
      if (phase === "menu" || phase === "paused") this.stop();
      if (phase === "countdown" && this.previousPhase !== "paused") {
        this.previousCount = -1;
        this.previousImpacts = 0;
        this.previousBest = null;
        this.lastImpact = -1;
      }
      if (phase === "racing" && this.previousPhase === "countdown")
        this.play("go", 0.8);
      if (phase === "finished") this.play("finish", 0.9);
      this.previousPhase = phase;
    }
    if (phase === "countdown") {
      const count = Math.ceil(sim.countdown);
      if (count !== this.previousCount) {
        this.play("countdown", 0.65);
        this.previousCount = count;
      }
    }
    if (phase === "racing") {
      if (
        sim.player.impacts > this.previousImpacts &&
        sim.time - this.lastImpact > 0.35
      ) {
        this.play("impact", 0.85);
        this.lastImpact = sim.time;
      }
      if (sim.player.best !== null && sim.player.best !== this.previousBest)
        this.play("go", 0.5);
    }
    this.previousImpacts = sim.player.impacts;
    this.previousBest = sim.player.best;
    this.updateEngine(sim);
  }
  private explosion() {
    const ctx = this.context;
    if (!ctx || !this.master || !this.enabled || ctx.state !== "running")
      return;
    const buffer = ctx.createBuffer(
        1,
        Math.floor(ctx.sampleRate * 1.3),
        ctx.sampleRate,
      ),
      data = buffer.getChannelData(0);
    let seed = 71,
      low = 0;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      low = low * 0.8 + (seed / 2147483648 - 1) * 0.2;
      data[i] = low * Math.exp((-i / data.length) * 4);
    }
    const source = ctx.createBufferSource(),
      gain = ctx.createGain(),
      filter = ctx.createBiquadFilter();
    source.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.value = 1400;
    gain.gain.value = 2;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start();
  }

  private buildEngine() {
    const ctx = this.context!;
    // A combustion/exhaust loop: broadband turbulent noise gated by six firing
    // pulses per two crank revolutions. It is a mechanical sound, not music.
    const sampleRate = ctx.sampleRate,
      length = sampleRate * 2;
    const exhaust = ctx.createBuffer(1, length, sampleRate),
      noise = ctx.createBuffer(1, length, sampleRate);
    const e = exhaust.getChannelData(0),
      n = noise.getChannelData(0);
    let seed = 1949,
      filtered = 0;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      filtered = filtered * 0.76 + white * 0.24;
      const t = i / sampleRate,
        phase = (t * 150) % 1,
        pulse = Math.exp(-phase * 9);
      const crank = Math.sin(t * Math.PI * 2 * 50);
      e[i] =
        Math.tanh(
          (pulse - 0.12) * 1.25 +
            filtered * 0.65 +
            white * pulse * 0.45 +
            crank * 0.12,
        ) * 0.7;
      n[i] = white;
    }
    this.engine = ctx.createBufferSource();
    this.engine.buffer = exhaust;
    this.engine.loop = true;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.frequency.value = 1600;
    this.engineFilter.Q.value = 0.6;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.12;
    this.engine.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(compressor);
    compressor.connect(this.master!);
    this.engine.start();
    // Original uneven-fire four-cylinder motorcycle exhaust. Each cycle has
    // four separately spaced pressure impulses; no recordings or music.
    const bikeBuffer = ctx.createBuffer(1, length, sampleRate),
      b = bikeBuffer.getChannelData(0);
    let smooth = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate,
        cycle = (t * 50) % 1;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      smooth = smooth * 0.68 + white * 0.32;
      let pulse = 0;
      for (const firing of [0, 0.22, 0.5, 0.72]) {
        const phase = (cycle - firing + 1) % 1;
        pulse += Math.exp(-phase * 92);
      }
      b[i] =
        Math.tanh(
          (pulse - 0.18) * 1.5 +
            smooth * 0.43 +
            Math.sin(t * Math.PI * 2 * 100) * 0.12,
        ) * 0.65;
    }
    this.bikeEngine = ctx.createBufferSource();
    this.bikeEngine.buffer = bikeBuffer;
    this.bikeEngine.loop = true;
    this.bikeFilter = ctx.createBiquadFilter();
    this.bikeFilter.type = "lowpass";
    this.bikeFilter.Q.value = 0.75;
    this.bikeGain = ctx.createGain();
    this.bikeGain.gain.value = 0;
    this.bikeEngine.connect(this.bikeFilter);
    this.bikeFilter.connect(this.bikeGain);
    this.bikeGain.connect(compressor);
    this.bikeEngine.start();
    const wind = ctx.createBufferSource();
    wind.buffer = noise;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 900;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master!);
    wind.start();
    const skid = ctx.createBufferSource();
    skid.buffer = noise;
    skid.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = "bandpass";
    skidFilter.frequency.value = 2200;
    skidFilter.Q.value = 2.5;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    skid.connect(skidFilter);
    skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.master!);
    skid.start();
  }

  private updateEngine(sim: Simulation) {
    if (
      !this.context ||
      !this.engine ||
      !this.engineGain ||
      !this.engineFilter ||
      !this.windGain ||
      !this.skidGain
    )
      return;
    const p = sim.player,
      ctx = this.context,
      now = ctx.currentTime;
    const active =
      this.enabled &&
      (sim.phase === "countdown" || sim.phase === "racing") &&
      !document.hidden &&
      !sim.player.crashed;
    const bike = sim.vehicle === "motorcycle";
    const thresholds = bike
      ? [0, 15, 30, 45, 60, 75]
      : [0, 15, 27, 39, 50, 61, 72, 82];
    let gear = 0;
    for (let i = 0; i < thresholds.length; i++)
      if (p.speed >= thresholds[i]) gear = i + 1;
    this.engineGear = p.speed < 0.5 ? 0 : gear;
    const lower = thresholds[Math.max(0, gear - 1)],
      upper = thresholds[gear] ?? 93;
    const rev = Math.max(
      0,
      Math.min(1, (p.speed - lower) / Math.max(1, upper - lower)),
    );
    this.engineRpm =
      sim.phase === "countdown"
        ? 4300
        : Math.max(2800, 5800 + rev * 6700 + p.throttle * 700);
    if (p.speed < 2) this.engineRpm = 2800 + p.throttle * 2600;
    if (bike)
      this.engineRpm =
        p.speed < 2
          ? 2400 + p.throttle * 4000
          : 6500 + rev * 8500 + p.throttle * 600;
    if (gear > this.lastGear && p.speed > 15) this.shiftUntil = now + 0.1;
    this.lastGear = gear;
    const shifting = now < this.shiftUntil;
    this.engine.playbackRate.setTargetAtTime(
      (this.engineRpm / (bike ? 7400 : 6000)) * (shifting ? 0.85 : 1),
      now,
      0.035,
    );
    this.engineFilter.frequency.setTargetAtTime(
      (bike ? 650 : 950) +
        this.engineRpm * (bike ? 0.12 : 0.16) +
        p.throttle * (bike ? 2400 : 1800),
      now,
      0.05,
    );
    this.engineGain.gain.setTargetAtTime(
      active && !bike
        ? (shifting ? 0.2 : 0.42) * (p.throttle > 0.1 ? 1 : 0.55)
        : 0,
      now,
      0.025,
    );
    this.bikeEngine?.playbackRate.setTargetAtTime(
      (this.engineRpm / 6000) * (shifting ? 0.82 : 1),
      now,
      0.03,
    );
    this.bikeFilter?.frequency.setTargetAtTime(
      800 + this.engineRpm * 0.15 + p.throttle * 1500,
      now,
      0.04,
    );
    this.bikeGain?.gain.setTargetAtTime(
      active && bike
        ? (shifting ? 0.17 : 0.38) * (p.throttle > 0.1 ? 1 : 0.55)
        : 0,
      now,
      0.025,
    );
    this.windGain.gain.setTargetAtTime(
      active ? Math.min(0.25, p.speed * p.speed * 0.000027) : 0,
      now,
      0.06,
    );
    this.skidGain.gain.setTargetAtTime(
      active ? Math.min(0.22, p.skid * 0.24) : 0,
      now,
      0.035,
    );
  }
}
