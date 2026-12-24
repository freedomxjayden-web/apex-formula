import { test } from "node:test";
import assert from "node:assert/strict";
import { Simulation, DT, formatTime } from "../src/simulation.ts";
import { at, nearest, LENGTH, WALL, wrap } from "../src/track.ts";

const coast = { throttle: 0, brake: 0, steer: 0 };
const gas = { throttle: 1, brake: 0, steer: 0 };

test("starting grid launches down the straight without requiring an immediate turn", () => {
  const s = new Simulation();
  s.reset("race");
  s.phase = "racing";
  for (let i = 0; i < 276; i++) s.step(gas);
  assert.ok(s.player.speed > 30);
  assert.ok(Math.abs(s.player.offset) < 8.5);
  assert.equal(s.player.impacts, 0);
});

test("track is continuous at timing line, with consistent nearest-point offsets", () => {
  const a = at(-0.01),
    b = at(LENGTH - 0.01);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.001);
  for (const d of [0, 100, 420, 800, 1400, 2000, LENGTH - 1]) {
    const p = at(d, 4),
      n = nearest(p.x, p.z, d);
    assert.ok(Math.abs(n.offset - 4) < 0.08);
    assert.ok(
      Math.min(wrap(n.distance - d, LENGTH), wrap(d - n.distance, LENGTH)) < 1,
    );
  }
});

test("menu and pause freeze simulation, countdown does not move cars", () => {
  const s = new Simulation(),
    initial = JSON.stringify(s.drivers);
  for (let i = 0; i < 100; i++) s.step(gas);
  assert.equal(s.time, 0);
  assert.equal(JSON.stringify(s.drivers), initial);
  s.reset("race");
  s.step(gas, 2);
  assert.equal(s.player.speed, 0);
  assert.equal(s.time, 0);
  const countdown = s.countdown;
  s.pause();
  s.step(gas, 1);
  assert.equal(s.countdown, countdown);
  s.resume();
  assert.equal(s.phase, "countdown");
  s.step(coast, 4);
  assert.equal(s.phase, "racing");
  s.step(gas);
  const speed = s.player.speed;
  s.pause();
  s.step(gas, 1);
  assert.equal(s.player.speed, speed);
});

test("braking and loose surfaces reduce speed; wall prevents escape", () => {
  const road = new Simulation(),
    gravel = new Simulation(),
    braking = new Simulation();
  for (const s of [road, gravel, braking]) {
    s.reset("practice");
    s.phase = "racing";
    s.player.speed = 30;
  }
  const p = at(gravel.player.distance, 13);
  Object.assign(gravel.player, p, { offset: 13 });
  for (let i = 0; i < 120; i++) {
    road.integrate(road.player, coast, DT);
    gravel.integrate(gravel.player, coast, DT);
    braking.integrate(braking.player, { ...coast, brake: 1 }, DT);
  }
  assert.ok(gravel.player.speed < road.player.speed - 8);
  assert.ok(braking.player.speed < 2);
  const s = new Simulation();
  s.reset("practice");
  Object.assign(s.player, at(100, WALL - 1.4), {
    distance: 100,
    offset: WALL - 1.4,
    speed: 40,
  });
  s.player.heading += Math.PI / 2;
  s.integrate(s.player, gas, 0.1);
  assert.ok(Math.abs(nearest(s.player.x, s.player.z, 100).offset) < WALL);
  assert.ok(s.player.speed < 35);
  assert.ok(s.player.impacts > 0);
});

test("fixed-step vehicle behavior stays consistent across frame subdivision", () => {
  const a = new Simulation(),
    b = new Simulation();
  a.reset("practice");
  b.reset("practice");
  for (let i = 0; i < 600; i++) a.integrate(a.player, gas, 1 / 120);
  for (let i = 0; i < 300; i++) b.integrate(b.player, gas, 1 / 60);
  assert.ok(Math.abs(a.player.speed - b.player.speed) < 0.15);
  assert.ok(Math.hypot(a.player.x - b.player.x, a.player.z - b.player.z) < 1);
});

test("first line crossing starts lap one, not a completed lap; recovery invalidates current lap", () => {
  const s = new Simulation();
  s.reset("practice");
  s.phase = "racing";
  while (s.player.laps === 0 && s.time < 8) s.step(s.aiInput(s.player));
  assert.equal(s.player.laps, 1);
  assert.equal(s.player.lastLap, null);
  assert.equal(s.player.best, null);
  const laps = s.player.laps,
    progress = s.player.progress,
    cp = s.player.checkpoint;
  s.recover();
  assert.equal(s.player.valid, false);
  assert.equal(s.player.laps, laps);
  assert.ok(s.player.progress < progress);
  assert.equal(s.player.checkpoint, cp);
});

test("skipping checkpoints cannot award laps or a best time", () => {
  const s = new Simulation();
  s.reset("practice");
  s.phase = "racing";
  Object.assign(s.player, at(30), {
    distance: 30,
    progress: 30,
    laps: 1,
    checkpoint: 0,
  });
  for (const distance of [LENGTH - 2, 2, 30, LENGTH - 2, 2]) {
    const p = at(distance);
    s.player.x = p.x;
    s.player.z = p.z;
    s.updateProgress(s.player);
  }
  assert.equal(s.player.laps, 1);
  assert.equal(s.player.best, null);
  assert.equal(s.player.finished, false);
});

test("full three-lap race completes through driving, produces valid lap records and ordered results", () => {
  const s = new Simulation();
  s.reset("race");
  for (let i = 0; i < 120 * 330 && s.phase !== "finished"; i++)
    s.step(s.aiInput(s.player));
  assert.equal(s.phase, "finished");
  assert.equal(s.player.laps, 4);
  assert.equal(s.player.checkpoint, 0);
  assert.ok(
    s.player.best !== null && s.player.best > 40 && s.player.best < 120,
  );
  assert.ok(s.bestRecord !== null);
  assert.ok(s.recordChanged);
  assert.ok(s.player.finishTime > 150 && s.player.finishTime < 330);
  assert.ok(s.drivers.every((d) => d.laps >= 3));
  const standings = s.standings();
  assert.ok(standings[0].finished);
  for (let i = 1; i < standings.length; i++)
    if (standings[i].finished)
      assert.ok(standings[i].finishTime >= standings[i - 1].finishTime);
  s.reset("race");
  assert.equal(s.phase, "countdown");
  assert.equal(s.player.laps, 0);
  assert.equal(s.time, 0);
});

test("all seven opponents independently finish when player stays on grid", () => {
  const s = new Simulation();
  s.reset("race");
  for (
    let i = 0;
    i < 120 * 340 && !s.drivers.slice(1).every((d) => d.finished);
    i++
  )
    s.step(coast);
  assert.ok(s.drivers.slice(1).every((d) => d.finished));
  assert.equal(s.player.finished, false);
});

test("practice continues after three laps and only valid laps establish a record", () => {
  const s = new Simulation();
  s.reset("practice");
  let invalidated = false;
  for (let i = 0; i < 120 * 340 && s.player.laps < 5; i++) {
    if (s.player.laps === 1 && !invalidated) {
      s.player.valid = false;
      invalidated = true;
    }
    s.step(s.aiInput(s.player));
    if (s.player.laps === 2 && s.player.checkpoint === 0)
      assert.equal(s.player.best, null);
  }
  assert.ok(s.player.laps >= 5);
  assert.equal(s.phase, "racing");
  assert.equal(s.drivers.length, 1);
  assert.ok(s.player.best !== null);
  assert.ok(s.bestRecord !== null);
});

test("time formatter handles minute carry and absent records", () => {
  assert.equal(formatTime(null), "—:——.———");
  assert.equal(formatTime(60.001), "1:00.001");
  assert.equal(formatTime(75.42), "1:15.420");
  assert.equal(formatTime(-1), "0:00.000");
});
