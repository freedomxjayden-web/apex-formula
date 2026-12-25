import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3, Group, Object3D } from "three";
import { Simulation, DT } from "../src/simulation.ts";
import { at } from "../src/track.ts";
import { animateCar } from "../src/car.ts";

for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
  for (const cockpit of [false, true])
    for (const [label, input] of [
      ["left", -1],
      ["right", 1],
    ] as const) {
      test(`${label} input moves to screen ${label}, heading ${heading.toFixed(2)}, ${cockpit ? "cockpit" : "chase"}`, () => {
        const s = new Simulation();
        s.reset("practice");
        const p = at(100);
        Object.assign(s.player, p, {
          distance: 100,
          heading,
          speed: 15,
          offset: 0,
        });
        const forward = new Vector3(Math.sin(heading), 0, Math.cos(heading));
        const origin = new Vector3(p.x, 0, p.z);
        const camera = new PerspectiveCamera(65, 16 / 9, 0.1, 100);
        camera.position
          .copy(origin)
          .addScaledVector(forward, cockpit ? -0.22 : -9);
        camera.position.y = cockpit ? 1.12 : 3.1;
        camera.lookAt(origin.clone().addScaledVector(forward, 30));
        camera.updateMatrixWorld(true);
        const straight = s.player.speed * 0.2;
        const reference = origin.clone().addScaledVector(forward, straight);
        reference.y = 0.5;
        for (let i = 0; i < 24; i++)
          s.integrate(s.player, { throttle: 0, brake: 0, steer: input }, DT);
        const moved = new Vector3(s.player.x, 0.5, s.player.z).project(camera),
          baseline = reference.project(camera);
        assert.ok(
          (moved.x - baseline.x) * input > 0,
          `screen displacement ${moved.x - baseline.x} must match ${label}`,
        );
      });
    }

test("front-wheel steering, rolling direction and steering wheel agree with physical movement", () => {
  const s = new Simulation();
  s.reset("practice");
  const car = new Group();
  car.userData = {
    body: new Object3D(),
    helmet: new Object3D(),
    steering: new Object3D(),
    wheels: Array.from({ length: 4 }, () => new Object3D()),
    spins: Array.from({ length: 4 }, () => new Object3D()),
  };
  for (const steer of [-1, 1]) {
    s.player.steer = steer;
    s.player.wheelTravel = 1;
    s.player.speed = 20;
    animateCar(car, s.player, DT, 0, false, false, true);
    const direction = new Vector3(0, 0, 1).applyAxisAngle(
      new Vector3(0, 1, 0),
      car.userData.wheels[0].rotation.y,
    );
    const screenRight = new Vector3(-1, 0, 0);
    assert.ok(direction.dot(screenRight) * steer > 0);
    assert.equal(car.userData.wheels[2].rotation.y, 0);
    // At the tyre bottom r=(0,-radius,0), positive omegaX produces -Z
    // contact velocity, cancelling forward +Z motion (no backwards rolling).
    assert.ok(car.userData.spins[0].rotation.x > 0);
    assert.ok(car.userData.steering.rotation.z * steer > 0);
  }
});

test("brake smoke, wheel travel and impact force represent actual driving events", () => {
  const s = new Simulation();
  s.reset("practice");
  s.player.speed = 32;
  s.integrate(s.player, { throttle: 0, brake: 1, steer: 0 }, DT);
  assert.ok(s.player.skid > 0.3);
  assert.ok(s.player.acceleration < 0);
  assert.ok(s.player.wheelTravel > 0);
  const before = s.player.recovery;
  s.recover();
  assert.equal(s.player.skid, 0);
  assert.equal(s.player.impactForce, 0);
  assert.equal(s.player.recovery, before + 1);
});
