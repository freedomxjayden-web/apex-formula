import {
  at,
  nearest,
  clamp,
  angleDiff,
  wrap,
  LENGTH,
  HALF_WIDTH,
  WALL,
  cornerSpeed,
} from "./track.ts";

export type Mode = "race" | "practice";
export type Phase = "menu" | "countdown" | "racing" | "paused" | "finished";
export interface Input {
  throttle: number;
  brake: number;
  /** Driver's perspective: -1 left, +1 right. Forward is local +Z. */
  steer: number;
}
export interface Driver {
  id: number;
  name: string;
  color: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  steer: number;
  distance: number;
  progress: number;
  offset: number;
  laps: number;
  checkpoint: number;
  lapStart: number;
  lastLap: number | null;
  best: number | null;
  valid: boolean;
  finished: boolean;
  finishTime: number;
  lane: number;
  stuck: number;
  impacts: number;
  acceleration: number;
  throttle: number;
  brake: number;
  skid: number;
  impactForce: number;
  wheelTravel: number;
  recovery: number;
}
export const LAPS = 3;
export const DT = 1 / 120;
const names = [
  "YOU",
  "S. MOREAU",
  "L. COSTA",
  "K. HAYASHI",
  "M. WEBER",
  "A. SILVA",
  "J. PARK",
  "R. ROSSI",
];
const colors = [
  0xeb3e25, 0x31b8b1, 0xeac746, 0x3a6bd6, 0xf2f0e5, 0xa36ed9, 0xe68c36,
  0x80aa5e,
];

export class Simulation {
  phase: Phase = "menu";
  mode: Mode = "race";
  drivers: Driver[] = [];
  time = 0;
  countdown = 5;
  previousPhase: "countdown" | "racing" = "racing";
  message = "";
  messageUntil = 0;
  bestRecord: number | null = null;
  recordChanged = false;
  constructor() {
    this.reset("race");
    this.phase = "menu";
  }
  get player() {
    return this.drivers[0];
  }
  reset(mode: Mode) {
    this.mode = mode;
    this.phase = "countdown";
    this.time = 0;
    this.countdown = 5;
    this.message = "";
    this.recordChanged = false;
    this.drivers = Array.from({ length: mode === "race" ? 8 : 1 }, (_, id) => {
      const distance = mode === "practice" ? -8 : -8 - Math.floor(id / 2) * 9;
      const lane = mode === "practice" ? 0 : id % 2 === 0 ? -2.6 : 2.6;
      const p = at(distance, lane);
      return {
        id,
        name: names[id],
        color: colors[id],
        x: p.x,
        z: p.z,
        heading: p.heading,
        speed: 0,
        steer: 0,
        distance: wrap(distance, LENGTH),
        progress: distance,
        offset: lane,
        laps: 0,
        checkpoint: -1,
        lapStart: 0,
        lastLap: null,
        best: null,
        valid: true,
        finished: false,
        finishTime: 0,
        lane,
        stuck: 0,
        impacts: 0,
        acceleration: 0,
        throttle: 0,
        brake: 0,
        skid: 0,
        impactForce: 0,
        wheelTravel: 0,
        recovery: 0,
      };
    });
  }
  pause() {
    if (this.phase === "countdown" || this.phase === "racing") {
      this.previousPhase = this.phase;
      this.phase = "paused";
    }
  }
  resume() {
    if (this.phase === "paused") this.phase = this.previousPhase;
  }
  announce(message: string, seconds = 3) {
    this.message = message;
    this.messageUntil = this.time + seconds;
  }
  recover(driver = this.player) {
    // Move back along the current lap, never award checkpoints or forward progress.
    const distance = driver.distance - 5;
    const p = at(distance, driver.id === 0 ? 0 : driver.lane);
    driver.x = p.x;
    driver.z = p.z;
    driver.heading = p.heading;
    driver.speed = 0;
    driver.steer = 0;
    driver.valid = false;
    driver.stuck = 0;
    driver.distance = wrap(distance, LENGTH);
    driver.progress -= 5;
    driver.acceleration = 0;
    driver.skid = 0;
    driver.impactForce = 0;
    driver.recovery++;
    if (driver.id === 0) this.announce("已返回賽道 · 此圈不計成績");
  }
  aiInput(d: Driver): Input {
    const look = 8 + d.speed * 0.42;
    let lane = d.lane * 0.6;
    for (const other of this.drivers) {
      if (other === d || other.finished) continue;
      const gap = wrap(other.distance - d.distance, LENGTH);
      if (gap < 32 && gap > 0 && Math.abs(other.offset - d.offset) < 3.2) {
        lane = other.offset >= 0 ? -4.6 : 4.6;
        break;
      }
    }
    const p = at(d.distance + look, lane);
    const error = angleDiff(Math.atan2(p.x - d.x, p.z - d.z), d.heading);
    const steer = clamp(
      -Math.atan2(2 * 3.5 * Math.sin(error), look) / 0.43,
      -1,
      1,
    );
    let target = cornerSpeed(d.distance) * (0.79 + d.id * 0.012);
    for (let ahead = 15; ahead <= 130; ahead += 15) {
      target = Math.min(
        target,
        Math.sqrt(
          (cornerSpeed(d.distance + ahead) * 0.87) ** 2 + 2 * 20 * ahead,
        ),
      );
    }
    if (Math.abs(d.offset) > HALF_WIDTH - 1) target = Math.min(target, 23);
    return {
      steer,
      throttle: d.speed < target ? 1 : 0,
      brake: clamp((d.speed - target) / 7, 0, 1),
    };
  }
  step(input: Input, dt = DT) {
    if (this.phase === "countdown") {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = "racing";
        this.countdown = 0;
        this.announce("GO · 找到你的煞車點", 3);
      }
      return;
    }
    if (this.phase !== "racing") return;
    this.time += dt;
    for (const d of this.drivers) {
      if (d.finished) continue;
      this.integrate(d, d.id === 0 ? input : this.aiInput(d), dt);
      this.updateProgress(d);
      if (d.id > 0) {
        d.stuck = d.speed < 1.5 ? d.stuck + dt : 0;
        if (d.stuck > 5) this.recover(d);
      }
    }
    this.collisions();
    if (this.mode === "race" && this.player.finished) this.phase = "finished";
  }
  integrate(d: Driver, input: Input, dt: number) {
    const previousSpeed = d.speed;
    d.throttle = clamp(input.throttle, 0, 1);
    d.brake = clamp(input.brake, 0, 1);
    d.impactForce = Math.max(0, d.impactForce - dt * 45);
    d.steer += (clamp(input.steer, -1, 1) - d.steer) * Math.min(1, dt * 7);
    const off = Math.abs(d.offset);
    const surface =
      off > HALF_WIDTH + 3.5
        ? "gravel"
        : off > HALF_WIDTH + 0.5
          ? "grass"
          : "road";
    const grip = surface === "road" ? 1 : surface === "grass" ? 0.48 : 0.32;
    const acceleration =
      Math.max(4.0, 17.5 - d.speed * 0.13) * clamp(input.throttle, 0, 1);
    const drag =
      0.6 +
      0.001 * d.speed * d.speed +
      (surface === "road" ? 0 : surface === "grass" ? 5.2 : 12);
    d.speed = clamp(
      d.speed +
        (acceleration - clamp(input.brake, 0, 1) * 31 * grip - drag) * dt,
      0,
      91,
    );
    // Camera looks along +Z: its screen-right vector is (-cos(h), 0, sin(h)).
    // Thus right input must DECREASE yaw. AI uses the same convention.
    const turn = -(d.speed / 3.5) * Math.tan(d.steer * 0.43);
    const lateralLimit =
      ((13 + d.speed * d.speed * 0.0024) * grip) / Math.max(d.speed, 1);
    d.heading += clamp(turn, -lateralLimit, lateralLimit) * dt;
    d.skid =
      surface === "road"
        ? clamp(
            Math.max(0, Math.abs(turn) / Math.max(0.01, lateralLimit) - 0.85) *
              0.6 +
              (d.brake > 0.75 && d.speed > 22 ? 0.4 : 0),
            0,
            1,
          )
        : 0;
    d.wheelTravel += d.speed * dt;
    d.x += Math.sin(d.heading) * d.speed * dt;
    d.z += Math.cos(d.heading) * d.speed * dt;
    const n = nearest(d.x, d.z, d.distance);
    d.offset = n.offset;
    if (Math.abs(n.offset) > WALL - 1.2) {
      const side = Math.sign(n.offset),
        limit = WALL - 1.25;
      d.x = n.x + Math.cos(n.heading) * limit * side;
      d.z = n.z - Math.sin(n.heading) * limit * side;
      const inward = n.heading - side * 0.12;
      d.heading += angleDiff(inward, d.heading) * 0.3;
      d.speed *= 0.66;
      d.impactForce = Math.max(d.impactForce, previousSpeed * 0.55);
      d.impacts++;
      d.offset = side * limit;
    }
    d.acceleration = (d.speed - previousSpeed) / dt;
    if (Math.abs(d.offset) > HALF_WIDTH + 1.5) {
      d.valid = false;
      if (d.id === 0 && this.time > this.messageUntil)
        this.announce("超出賽道界線 · 此圈不計成績", 2);
    }
  }
  updateProgress(d: Driver) {
    const n = nearest(d.x, d.z, d.distance);
    let delta = n.distance - d.distance;
    if (delta < -LENGTH / 2) delta += LENGTH;
    if (delta > LENGTH / 2) delta -= LENGTH;
    // A discontinuity cannot advance a lap (teleports/cuts never award progress).
    if (Math.abs(delta) > 8) {
      d.valid = false;
      d.distance = n.distance;
      return;
    }
    d.progress += delta;
    d.distance = n.distance;
    d.offset = n.offset;
    const sector = Math.floor((n.distance / LENGTH) * 12);
    if (delta > 0 && sector === d.checkpoint + 1) d.checkpoint = sector;
    if (delta > 0 && sector === 0 && d.checkpoint === 11) {
      // Initial crossing arms the timer; subsequent crossings require every sector.
      if (d.laps > 0) {
        const time = this.time - d.lapStart;
        d.lastLap = time;
        if (d.valid && time > 10) {
          d.best = d.best === null ? time : Math.min(d.best, time);
          if (
            d.id === 0 &&
            (this.bestRecord === null || time < this.bestRecord)
          ) {
            this.bestRecord = time;
            this.recordChanged = true;
            this.announce("個人最佳圈！", 4);
          }
        }
      }
      d.laps++;
      d.checkpoint = 0;
      d.lapStart = this.time;
      d.valid = true;
      if (this.mode === "race" && d.laps > LAPS) {
        d.finished = true;
        d.finishTime = this.time;
      }
    }
    // Cars start just behind the timing line, not after a completed lap.
    if (d.laps === 0 && d.progress >= 0 && sector === 0) {
      d.laps = 1;
      d.checkpoint = 0;
      d.lapStart = this.time;
      d.valid = true;
    }
  }
  collisions() {
    for (let i = 0; i < this.drivers.length; i++)
      for (let j = i + 1; j < this.drivers.length; j++) {
        const a = this.drivers[i],
          b = this.drivers[j];
        if (a.finished || b.finished) continue;
        const dx = b.x - a.x,
          dz = b.z - a.z;
        // Ellipse in the leading car's frame: open-wheel cars are long and narrow.
        const side = dx * Math.cos(a.heading) - dz * Math.sin(a.heading);
        const forward = dx * Math.sin(a.heading) + dz * Math.cos(a.heading);
        if ((side / 2.4) ** 2 + (forward / 5.2) ** 2 >= 1) continue;
        const length = Math.max(0.01, Math.hypot(dx, dz));
        const push = 0.11;
        a.x -= (dx / length) * push;
        a.z -= (dz / length) * push;
        b.x += (dx / length) * push;
        b.z += (dz / length) * push;
        const speed = Math.min(a.speed, b.speed);
        if (forward > 0) a.speed = Math.min(a.speed, speed + 0.5);
        else b.speed = Math.min(b.speed, speed + 0.5);
      }
  }
  standings() {
    return [...this.drivers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
  }
}

export function formatTime(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "—:——.———";
  const ms = Math.floor(Math.max(0, seconds) * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}
