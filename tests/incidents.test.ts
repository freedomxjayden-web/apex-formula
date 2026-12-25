import { test } from "node:test";
import assert from "node:assert/strict";
import { Simulation, DT } from "../src/simulation.ts";
import { at, LENGTH } from "../src/track.ts";

test("severe normal impact explodes once, input freezes and recovery adds one penalty", () => {
  const s = new Simulation();
  s.reset("race");
  s.phase = "racing";
  s.time = 10;
  Object.assign(s.player, at(100, 16.3), {
    distance: 100,
    offset: 16.3,
    speed: 50,
  });
  s.player.heading += Math.PI / 2;
  for (let i = 0; i < 20 && !s.player.crashed; i++)
    s.step({ throttle: 1, brake: 0, steer: 0 });
  assert.ok(s.player.crashed);
  assert.equal(s.player.crashCount, 1);
  assert.equal(s.player.speed, 0);
  const [x, z] = [s.player.x, s.player.z];
  for (let i = 0; i < 30; i++) s.step({ throttle: 1, brake: 0, steer: 1 });
  assert.equal(s.player.x, x);
  assert.equal(s.player.z, z);
  assert.equal(s.player.crashCount, 1);
  s.recover();
  assert.ok(s.player.crashed, "recovery waits for burst to settle");
  s.time += 2;
  s.recover();
  assert.equal(s.player.penalty, 5);
  assert.equal(s.player.valid, false);
  assert.equal(s.player.crashed, false);
  assert.ok(s.player.protectedUntil > s.time);
  s.recover();
  assert.equal(
    s.player.penalty,
    5,
    "normal reset cannot add second accident penalty",
  );
});
test("glancing contact does not explode and practice recovery has no time penalty", () => {
  const s = new Simulation();
  s.reset("practice");
  s.phase = "racing";
  s.time = 10;
  Object.assign(s.player, at(100, 16.7), {
    distance: 100,
    offset: 16.7,
    speed: 15,
  });
  s.integrate(s.player, { throttle: 0, brake: 0, steer: 0 }, 0.1);
  assert.equal(s.player.crashed, false);
  s.crash(s.player, 40);
  s.time += 2;
  s.recover();
  assert.equal(s.player.penalty, 0);
  assert.equal(s.player.valid, false);
});
test("aids reduce lockup, launch wheelspin and lateral instability", () => {
  const assisted = new Simulation(),
    raw = new Simulation();
  for (const s of [assisted, raw]) {
    s.reset("practice");
    s.phase = "racing";
    s.player.speed = 30;
  }
  raw.assists = false;
  for (let i = 0; i < 12; i++)
    for (const s of [assisted, raw])
      s.integrate(s.player, { throttle: 0, brake: 1, steer: 1 }, DT);
  assert.equal(raw.player.locked, true);
  assert.equal(assisted.player.locked, false);
  raw.reset("practice");
  assisted.reset("practice");
  for (const s of [assisted, raw])
    s.integrate(s.player, { throttle: 1, brake: 0, steer: 0 }, DT);
  assert.ok(raw.player.wheelSlip > assisted.player.wheelSlip);
  for (const s of [assisted, raw]) {
    s.player.speed = 35;
    s.player.steer = 1;
  }
  for (let i = 0; i < 25; i++)
    for (const s of [assisted, raw])
      s.integrate(s.player, { throttle: 1, brake: 0, steer: 1 }, DT);
  assert.ok(
    Math.abs(raw.player.lateralSpeed) > Math.abs(assisted.player.lateralSpeed),
  );
});
test("car-to-car impact uses closing velocity; ghost prevents repeat contact", () => {
  const s = new Simulation();
  s.reset("race");
  s.phase = "racing";
  s.time = 10;
  const a = s.drivers[0],
    b = s.drivers[1];
  Object.assign(a, at(100), { speed: 60 });
  Object.assign(b, at(103), { speed: 0 });
  s.collisions();
  assert.ok(a.crashed);
  assert.ok(b.crashed);
  s.time += 2;
  s.recover(a);
  const count = a.crashCount;
  Object.assign(b, { x: a.x, z: a.z });
  s.collisions();
  assert.equal(a.crashCount, count);
});
test("AI avoids incidents and final timing includes penalties", () => {
  const s = new Simulation();
  s.reset("race");
  s.phase = "racing";
  s.time = 10;
  const a = s.drivers[1],
    b = s.drivers[2];
  Object.assign(a, at(100), { distance: 100, speed: 35, offset: 0 });
  Object.assign(b, at(120), { distance: 120, crashed: true, offset: 0 });
  assert.ok(s.aiInput(a).brake > 0);
  const p = s.player;
  Object.assign(p, at(0.1), {
    distance: LENGTH - 0.1,
    checkpoint: 11,
    laps: 3,
    penalty: 5,
    progress: LENGTH * 3 - 0.1,
    lapStart: 0,
  });
  s.time = 220;
  s.updateProgress(p);
  assert.equal(p.finished, true);
  assert.equal(p.finishTime, 225);
});
