import type { Simulation } from "./simulation.ts";

type Cue = "click" | "countdown" | "go" | "impact" | "finish";
const files: Cue[] = ["click", "countdown", "go", "impact", "finish"];

/** Plays existing CC0 samples only. No oscillators, synthesis or generated audio. */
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
  }
}
