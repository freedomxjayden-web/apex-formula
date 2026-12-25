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

export type Vehicle = "formula" | "motorcycle";
export type Incident = "none" | "low-side" | "high-side" | "impact";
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
  lateralSpeed: number;
  yawRate: number;
  wheelSlip: number;
  locked: boolean;
  crashed: boolean;
  crashAt: number;
  crashCount: number;
  penalty: number;
  protectedUntil: number;
  damage: number;
  contactCooldown: number;
  lean: number;
  instability: number;
  previousSlip: number;
  incident: Incident;
  crashSpeed: number;
  slideSpeed: number;
  crashHeading: number;
  crashSide: number;
  fire: boolean;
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
  0xa3192d, 0x31b8b1, 0xeac746, 0x3a6bd6, 0xf2f0e5, 0xa36ed9, 0xe68c36,
  0x80aa5e,
];

export class Simulation {
  phase: Phase = "menu";
  mode: Mode = "race";
  vehicle: Vehicle = "formula";
  drivers: Driver[] = [];
  time = 0;
  countdown = 5;
  previousPhase: "countdown" | "racing" = "racing";
  message = "";
  messageUntil = 0;
  bestRecord: number | null = null;
  recordChanged = false;
  assists = true;
  constructor() {
    this.reset("race");
    this.phase = "menu";
  }
  get player() {
    return this.drivers[0];
  }
  reset(mode: Mode, vehicle: Vehicle = this.vehicle) {
    this.vehicle = vehicle;
    this.bestRecord = null;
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
        lateralSpeed: 0,
        yawRate: 0,
        wheelSlip: 0,
        locked: false,
        crashed: false,
        crashAt: 0,
        crashCount: 0,
        penalty: 0,
        protectedUntil: 0,
        damage: 0,
        contactCooldown: 0,
        lean: 0,
        instability: 0,
        previousSlip: 0,
        incident: "none",
        crashSpeed: 0,
        slideSpeed: 0,
        crashHeading: p.heading,
        crashSide: 1,
        fire: false,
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
    if (driver.crashed && this.time - driver.crashAt < 1.5) return;
    const wasCrashed = driver.crashed;
    // Move back along the current lap, never award checkpoints or forward progress.
    const distance = driver.distance - 5;
    let lane = driver.id === 0 ? 0 : driver.lane;
    for (const candidate of [lane, -4.8, 4.8, 0]) {
      const point = at(distance, candidate);
      if (
        !this.drivers.some(
          (d) =>
            d !== driver &&
            !d.finished &&
            Math.hypot(d.x - point.x, d.z - point.z) < 7,
        )
      ) {
        lane = candidate;
        break;
      }
    }
    const p = at(distance, lane);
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
    driver.lateralSpeed = 0;
    driver.yawRate = 0;
    driver.locked = false;
    driver.wheelSlip = 0;
    driver.crashed = false;
    driver.lean = 0;
    driver.instability = 0;
    driver.previousSlip = 0;
    driver.incident = "none";
    driver.slideSpeed = 0;
    driver.fire = false;
    driver.damage = 0;
    driver.protectedUntil = this.time + 3;
    if (wasCrashed && this.mode === "race") driver.penalty += 5;
    if (driver.id === 0) this.announce("已返回賽道 · 此圈不計成績");
  }
  crash(d: Driver, force: number, incident: Incident = "impact") {
    if (d.crashed || d.finished || this.time < d.protectedUntil) return;
    d.incident = incident;
    d.crashSpeed = d.speed;
    d.slideSpeed = this.vehicle === "motorcycle" ? d.speed * 0.65 : 0;
    d.crashHeading = d.heading;
    d.crashSide = Math.sign(d.lean || -d.steer) || 1;
    d.fire =
      this.vehicle === "formula" || (incident === "impact" && force > 30);
    d.crashed = true;
    d.crashAt = this.time;
    d.crashCount++;
    d.speed = 0;
    d.lateralSpeed = 0;
    d.yawRate = 0;
    d.throttle = 0;
    d.skid = 0;
    d.valid = false;
    d.damage = 1;
    d.impactForce = Math.max(d.impactForce, force);
    d.impacts++;
    if (d.id === 0)
      this.announce(
        this.vehicle === "formula"
          ? "嚴重撞擊 · 車輛失去動力"
          : incident === "low-side"
            ? "LOW-SIDE · 輪胎失去抓地"
            : incident === "high-side"
              ? "HIGH-SIDE · 後輪突然恢復抓地"
              : "撞擊跌車 · 請安全復位",
        3,
      );
  }
  aiInput(d: Driver): Input {
    const look =
      this.vehicle === "motorcycle" ? 10 + d.speed * 0.5 : 8 + d.speed * 0.42;
    let lane = d.lane * 0.6;
    for (const other of this.drivers) {
      if (other === d || other.finished) continue;
      const gap = wrap(other.distance - d.distance, LENGTH);
      if (
        gap < (other.crashed ? 70 : 32) &&
        gap > 0 &&
        Math.abs(other.offset - d.offset) < (other.crashed ? 6 : 3.2)
      ) {
        lane = other.offset >= 0 ? -4.6 : 4.6;
        break;
      }
    }
    if (this.vehicle === "motorcycle") {
      lane = d.lane * 0.8;
      for (const other of this.drivers) {
        let gap = wrap(other.distance - d.distance, LENGTH);
        if (gap > LENGTH - 8) gap -= LENGTH;
        if (
          other === d ||
          other.finished ||
          gap < -6 ||
          gap > (other.crashed ? 65 : 32)
        )
          continue;
        if (
          Math.abs(other.offset - lane) < (other.crashed ? 2.3 : 1.7) &&
          (other.crashed ||
            other.speed < 3 ||
            other.speed < Math.min(12, d.speed - 5))
        ) {
          // Pass on the nearest clear side; never send both starting rows
          // across one another. Keep the lane until the rear wheel clears.
          const outer = (Math.sign(d.lane) || 1) * 4.8;
          for (const candidate of [outer, 0, -outer]) {
            if (Math.abs(candidate - other.offset) < 1.8) continue;
            const clear = !this.drivers.some(
              (o) =>
                o !== d &&
                o !== other &&
                !o.finished &&
                Math.abs(o.offset - candidate) < 1.5 &&
                Math.min(
                  wrap(o.distance - d.distance, LENGTH),
                  wrap(d.distance - o.distance, LENGTH),
                ) < 14,
            );
            if (clear) {
              lane = candidate;
              break;
            }
          }
        }
      }
    }
    const p = at(d.distance + look, lane);
    const error = angleDiff(Math.atan2(p.x - d.x, p.z - d.z), d.heading);
    let steer = clamp(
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
    if (this.vehicle === "motorcycle") {
      // Invert the lean-driven bicycle model at the preview speed, including
      // its steering blend, so AI does not use four-wheel steering gains.
      const curvature = (2 * Math.sin(error)) / look;
      const blend = clamp((d.speed - 3) / 12, 0, 1);
      const yawPerInput =
        (((1 - blend) * Math.max(d.speed, 0.1)) / 1.46) * 0.38 +
        (blend * 9.81 * Math.tan(0.9)) / Math.max(d.speed, 3);
      steer = clamp((-curvature * d.speed) / Math.max(0.1, yawPerInput), -1, 1);
      target *= 0.7;
      for (let ahead = 12; ahead <= 140; ahead += 12)
        target = Math.min(
          target,
          Math.sqrt(
            (cornerSpeed(d.distance + ahead) * 0.58) ** 2 + 2 * 10 * ahead,
          ),
        );
    }
    if (Math.abs(d.offset) > HALF_WIDTH - 1) target = Math.min(target, 23);
    for (const other of this.drivers)
      if (
        other !== d &&
        other.crashed &&
        wrap(other.distance - d.distance, LENGTH) < 55
      )
        target = Math.min(target, 22);
    if (this.vehicle === "motorcycle")
      for (const other of this.drivers) {
        if (other === d || other.finished || other.crashed) continue;
        const gap = wrap(other.distance - d.distance, LENGTH);
        if (gap > 0 && gap < 32 && Math.abs(other.offset - lane) < 1.7)
          target = Math.min(target, Math.max(0, other.speed + (gap - 6) * 0.5));
      }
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
      if (d.crashed) {
        if (this.vehicle === "motorcycle" && d.slideSpeed > 0) {
          const point = nearest(d.x, d.z, d.distance);
          const travel = Math.min(
            d.slideSpeed * dt,
            Math.max(0, WALL - 0.8 - Math.abs(point.offset)),
          );
          d.x += Math.sin(d.crashHeading) * travel;
          d.z += Math.cos(d.crashHeading) * travel;
          d.slideSpeed = Math.max(
            0,
            d.slideSpeed - dt * (Math.abs(point.offset) > HALF_WIDTH ? 12 : 8),
          );
          d.impactForce = Math.max(0, d.impactForce - dt * 45);
        }
        if (d.id > 0 && this.time - d.crashAt > 4) this.recover(d);
        continue;
      }
      if (d.protectedUntil > 0 && this.time >= d.protectedUntil) {
        if (
          this.drivers.some(
            (o) =>
              o !== d && !o.finished && Math.hypot(o.x - d.x, o.z - d.z) < 6,
          )
        )
          d.protectedUntil = this.time + 0.2;
      }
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
    if (d.crashed) return;
    if (this.vehicle === "motorcycle") {
      this.integrateBike(d, input, dt);
      return;
    }
    const previousSpeed = d.speed;
    d.throttle = clamp(input.throttle, 0, 1);
    d.brake = clamp(input.brake, 0, 1);
    d.impactForce = Math.max(0, d.impactForce - dt * 45);
    d.contactCooldown = Math.max(0, d.contactCooldown - dt);
    d.steer += (clamp(input.steer, -1, 1) - d.steer) * Math.min(1, dt * 7);
    const off = Math.abs(d.offset);
    const surface =
      off > HALF_WIDTH + 3.5
        ? "gravel"
        : off > HALF_WIDTH + 0.5
          ? "grass"
          : "road";
    const assisted = this.assists || d.id > 0;
    const grip =
      (surface === "road" ? 1 : surface === "grass" ? 0.48 : 0.32) *
      (1 - d.damage * 0.22);
    d.wheelSlip =
      d.throttle > 0.8 && d.speed < 23
        ? clamp(
            ((23 - d.speed) / 23) *
              (surface === "road" ? 0.48 : 1.2) *
              (assisted ? 0.25 : 1),
            0,
            1,
          )
        : 0;
    d.locked = !assisted && d.brake > 0.85 && d.speed > 16;
    const acceleration =
      Math.max(4.0, 17.5 - d.speed * 0.13) * clamp(input.throttle, 0, 1);
    const drag =
      0.6 +
      0.001 * d.speed * d.speed +
      (surface === "road" ? 0 : surface === "grass" ? 5.2 : 12);
    d.speed = clamp(
      d.speed +
        (acceleration * (1 - d.wheelSlip * 0.35) -
          clamp(input.brake, 0, 1) * 31 * grip * (d.locked ? 0.72 : 1) -
          drag) *
          dt,
      0,
      91,
    );
    // Camera looks along +Z: its screen-right vector is (-cos(h), 0, sin(h)).
    // Thus right input must DECREASE yaw. AI uses the same convention.
    const turn = -(d.speed / 3.5) * Math.tan(d.steer * 0.43);
    const lateralLimit =
      ((13 + d.speed * d.speed * 0.0024) * grip) / Math.max(d.speed, 1);
    const demanded =
      clamp(turn, -lateralLimit, lateralLimit) * (d.locked ? 0.3 : 1);
    d.yawRate += (demanded - d.yawRate) * Math.min(1, dt * (assisted ? 16 : 6));
    const excess = Math.max(0, Math.abs(turn) - lateralLimit);
    const instability = (!assisted ? 1 : 0.14) * (surface === "road" ? 1 : 1.5);
    d.yawRate += Math.sign(turn) * excess * instability * dt * 0.7;
    const headingBefore = d.heading;
    d.heading += d.yawRate * dt;
    // Preserve inertia in world space while chassis rotates: real lateral velocity.
    const desiredLateral = -d.speed * Math.sin(d.heading - headingBefore);
    d.lateralSpeed += desiredLateral * (assisted ? 0.35 : 1);
    d.lateralSpeed *= Math.exp(-dt * grip * (assisted ? 10 : 2.5));
    d.lateralSpeed = clamp(d.lateralSpeed, -24, 24);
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
    d.skid = clamp(
      Math.max(
        d.skid,
        Math.abs(d.lateralSpeed) / 7,
        d.locked ? 0.8 : 0,
        d.wheelSlip,
      ),
      0,
      1,
    );
    d.wheelTravel += d.speed * dt;
    d.x +=
      (Math.sin(d.heading) * d.speed + Math.cos(d.heading) * d.lateralSpeed) *
      dt;
    d.z +=
      (Math.cos(d.heading) * d.speed - Math.sin(d.heading) * d.lateralSpeed) *
      dt;
    const n = nearest(d.x, d.z, d.distance);
    d.offset = n.offset;
    if (Math.abs(n.offset) > WALL - 1.2) {
      const side = Math.sign(n.offset),
        limit = WALL - 1.25;
      d.x = n.x + Math.cos(n.heading) * limit * side;
      d.z = n.z - Math.sin(n.heading) * limit * side;
      const normalSpeed = Math.abs(
        Math.sin(d.heading - n.heading) * previousSpeed + d.lateralSpeed,
      );
      if (normalSpeed > 22) {
        this.crash(d, normalSpeed);
        return;
      }
      const inward = n.heading - side * 0.12;
      d.heading += angleDiff(inward, d.heading) * 0.3;
      d.speed *= 0.66;
      d.impactForce = Math.max(d.impactForce, previousSpeed * 0.55);
      d.impacts++;
      d.offset = side * limit;
      d.lateralSpeed = -side * Math.min(3, normalSpeed * 0.15);
      d.yawRate *= 0.35;
      if (normalSpeed > 7)
        d.damage = clamp(d.damage + normalSpeed * 0.008, 0, 0.75);
    }
    d.acceleration = (d.speed - previousSpeed) / dt;
    if (Math.abs(d.offset) > HALF_WIDTH + 1.5) {
      d.valid = false;
      if (d.id === 0 && this.time > this.messageUntil)
        this.announce("超出賽道界線 · 此圈不計成績", 2);
    }
  }
  integrateBike(d: Driver, input: Input, dt: number) {
    const previousSpeed = d.speed;
    const assisted = this.assists || d.id > 0;
    d.throttle = clamp(input.throttle, 0, 1);
    d.brake = clamp(input.brake, 0, 1);
    d.impactForce = Math.max(0, d.impactForce - dt * 45);
    d.contactCooldown = Math.max(0, d.contactCooldown - dt);
    d.steer += (clamp(input.steer, -1, 1) - d.steer) * Math.min(1, dt * 5.5);
    const off = Math.abs(d.offset);
    const grip =
      (off < HALF_WIDTH + 0.4 ? 1 : off < HALF_WIDTH + 3.5 ? 0.48 : 0.3) *
      (1 - d.damage * 0.2);
    const blend = clamp((d.speed - 3) / 12, 0, 1);
    const maxLean = assisted ? 0.9 : 1.04;
    const targetLean = -d.steer * maxLean * blend;
    d.lean +=
      (targetLean - d.lean) * (1 - Math.exp(-dt * (assisted ? 5.5 : 4)));
    // Combined friction circle: cornering, braking and drive share the tyres.
    const lateralG = Math.abs(Math.tan(d.lean));
    const brakeG = d.brake * (assisted ? 0.8 : 1.1);
    const demand = Math.hypot(lateralG, brakeG);
    const capacity = 1.42 * grip;
    const excess = Math.max(0, demand - capacity);
    const oldSlip = d.previousSlip;
    d.wheelSlip = clamp(
      (d.throttle *
        (1 - d.brake) *
        Math.max(0, lateralG - 0.55) *
        (assisted ? 0.38 : 1.35)) /
        grip +
        (((d.throttle * Math.max(0, 20 - d.speed)) / 20) *
          (assisted ? 0.12 : 0.55)) /
          grip,
      0,
      1,
    );
    d.locked = !assisted && d.brake > 0.9 && d.speed > 12;
    const acceleration =
      Math.max(3.0, 17.2 - d.speed * 0.135) *
      d.throttle *
      (1 - d.brake) *
      (1 - d.wheelSlip * 0.45);
    const braking =
      d.brake * (assisted ? 13.5 : 17) * grip * (d.locked ? 0.65 : 1);
    const drag =
      0.35 +
      d.speed * d.speed * 0.00095 +
      (off < HALF_WIDTH + 0.4 ? 0 : off < HALF_WIDTH + 3.5 ? 4 : 9);
    d.speed = clamp(d.speed + (acceleration - braking - drag) * dt, 0, 91);
    // Local +Z forward, +X driver-left. Lean-positive means physical LEFT.
    const lowSpeedYaw = (-d.speed / 1.46) * Math.tan(d.steer * 0.38);
    const leanYaw = (9.81 * Math.tan(d.lean)) / Math.max(d.speed, 3);
    const yaw = lowSpeedYaw * (1 - blend) + leanYaw * blend;
    const yawLimit = (9.81 * capacity) / Math.max(d.speed, 3);
    const targetYaw = clamp(yaw, -yawLimit, yawLimit) * (d.locked ? 0.45 : 1);
    d.yawRate += (targetYaw - d.yawRate) * (1 - Math.exp(-dt * 9));
    const before = d.heading;
    d.heading += d.yawRate * dt;
    d.lateralSpeed +=
      -d.speed * Math.sin(d.heading - before) * (assisted ? 0.25 : 0.7);
    d.lateralSpeed += Math.sign(-d.lean) * excess * dt * 3;
    d.lateralSpeed *= Math.exp(-dt * grip * (assisted ? 8 : 3));
    d.skid = clamp(
      Math.max(
        excess * 1.5,
        d.wheelSlip,
        Math.abs(d.lateralSpeed) / 5,
        d.locked ? 0.9 : 0,
      ),
      0,
      1,
    );
    d.instability = Math.max(
      0,
      d.instability + (excess > 0.04 && d.speed > 8 ? excess * 2.4 : -1.8) * dt,
    );
    d.previousSlip = d.wheelSlip;
    d.wheelTravel += d.speed * dt;
    d.x +=
      (Math.sin(d.heading) * d.speed + Math.cos(d.heading) * d.lateralSpeed) *
      dt;
    d.z +=
      (Math.cos(d.heading) * d.speed - Math.sin(d.heading) * d.lateralSpeed) *
      dt;
    d.acceleration = (d.speed - previousSpeed) / dt;
    const n = nearest(d.x, d.z, d.distance);
    d.offset = n.offset;
    if (Math.abs(n.offset) > WALL - 0.6) {
      const side = Math.sign(n.offset);
      d.x = n.x + Math.cos(n.heading) * (WALL - 0.65) * side;
      d.z = n.z - Math.sin(n.heading) * (WALL - 0.65) * side;
      const force = Math.abs(
        Math.sin(d.heading - n.heading) * previousSpeed + d.lateralSpeed,
      );
      if (force > 7) {
        this.crash(d, force);
        return;
      }
      d.heading += angleDiff(n.heading - side * 0.1, d.heading) * 0.4;
      d.speed *= 0.8;
      d.lateralSpeed = 0;
      d.damage = clamp(d.damage + 0.04, 0, 0.7);
      d.impacts++;
      d.impactForce = force;
    }
    if (this.time >= d.protectedUntil && d.speed > 8) {
      if (
        d.instability > 0.32 ||
        (d.locked && Math.abs(d.lean) > 0.55 && d.instability > 0.12)
      ) {
        this.crash(d, d.speed * 0.2, "low-side");
        return;
      }
      if (
        !assisted &&
        oldSlip > 0.58 &&
        oldSlip - d.wheelSlip > 0.35 &&
        Math.abs(d.lean) > 0.48
      ) {
        this.crash(d, d.speed * 0.25, "high-side");
        return;
      }
    }
    if (off > HALF_WIDTH + 1.5) {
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
        d.finishTime = this.time + d.penalty;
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
        if (
          a.finished ||
          b.finished ||
          this.time < a.protectedUntil ||
          this.time < b.protectedUntil
        )
          continue;
        const dx = b.x - a.x,
          dz = b.z - a.z;
        // Ellipse in the leading car's frame: open-wheel cars are long and narrow.
        const side = dx * Math.cos(a.heading) - dz * Math.sin(a.heading);
        const forward = dx * Math.sin(a.heading) + dz * Math.cos(a.heading);
        if (
          (side / (this.vehicle === "motorcycle" ? 0.85 : 2.4)) ** 2 +
            (forward / (this.vehicle === "motorcycle" ? 2.15 : 5.2)) ** 2 >=
          1
        )
          continue;
        const length = Math.max(0.01, Math.hypot(dx, dz)),
          nx = length < 0.02 ? Math.cos(a.heading) : dx / length,
          nz = length < 0.02 ? -Math.sin(a.heading) : dz / length;
        const avx =
            Math.sin(a.heading) * a.speed +
            Math.cos(a.heading) * a.lateralSpeed,
          avz =
            Math.cos(a.heading) * a.speed -
            Math.sin(a.heading) * a.lateralSpeed;
        const bvx =
            Math.sin(b.heading) * b.speed +
            Math.cos(b.heading) * b.lateralSpeed,
          bvz =
            Math.cos(b.heading) * b.speed -
            Math.sin(b.heading) * b.lateralSpeed;
        const closing = Math.max(0, (avx - bvx) * nx + (avz - bvz) * nz);
        const push = 0.12;
        if (!a.crashed) {
          a.x -= nx * push;
          a.z -= nz * push;
        }
        if (!b.crashed) {
          b.x += nx * push;
          b.z += nz * push;
        }
        if (closing > (this.vehicle === "motorcycle" ? 9 : 24)) {
          this.crash(a, closing);
          this.crash(b, closing);
          continue;
        }
        if (closing > 3 && a.contactCooldown <= 0 && b.contactCooldown <= 0) {
          for (const [d, sign] of [
            [a, -1],
            [b, 1],
          ] as const) {
            if (d.crashed) continue;
            d.lateralSpeed +=
              sign *
              closing *
              0.14 *
              (nx * Math.cos(d.heading) - nz * Math.sin(d.heading));
            d.yawRate += sign * side * 0.08;
            d.damage = clamp(d.damage + closing * 0.006, 0, 0.75);
            d.impactForce = Math.max(d.impactForce, closing);
            d.impacts++;
            d.contactCooldown = 0.3;
          }
        }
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
