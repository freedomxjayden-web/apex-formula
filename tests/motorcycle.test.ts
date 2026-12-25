import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Box3, Vector3, PerspectiveCamera, Mesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Simulation, DT } from "../src/simulation.ts";
import { at, LENGTH } from "../src/track.ts";
import { bikeRequired, configureBike, animateBike } from "../src/bike.ts";
import { Group } from "three";

for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
  for (const cockpit of [false, true])
    for (const steer of [-1, 1])
      test(`motorcycle screen direction ${steer}, heading ${heading}, cockpit ${cockpit}`, () => {
        const s = new Simulation();
        s.reset("practice", "motorcycle");
        const p = at(100);
        Object.assign(s.player, p, {
          distance: 100,
          heading,
          speed: 20,
          offset: 0,
        });
        const forward = new Vector3(Math.sin(heading), 0, Math.cos(heading)),
          origin = new Vector3(p.x, 0, p.z);
        const camera = new PerspectiveCamera(75, 16 / 9, 0.1, 100);
        camera.position
          .copy(origin)
          .addScaledVector(forward, cockpit ? -0.3 : -5);
        camera.position.y = cockpit ? 1.32 : 2.25;
        camera.lookAt(origin.clone().addScaledVector(forward, 30));
        camera.updateMatrixWorld(true);
        const reference = origin.clone().addScaledVector(forward, 20 * 0.3);
        reference.y = 0.5;
        for (let i = 0; i < 36; i++)
          s.integrate(s.player, { throttle: 0, brake: 0, steer }, DT);
        const moved = new Vector3(s.player.x, 0.5, s.player.z).project(camera);
        assert.ok((moved.x - reference.project(camera).x) * steer > 0);
        assert.ok(
          s.player.lean * steer < 0,
          "physical lean must agree with screen direction",
        );
      });

test("motorcycle low-side is a sliding fall without fire; reset and recovery clear state", () => {
  const s = new Simulation();
  s.reset("practice", "motorcycle");
  s.phase = "racing";
  const p = at(100, 11);
  Object.assign(s.player, p, { distance: 100, offset: 11, speed: 35 });
  for (let i = 0; i < 240 && !s.player.crashed; i++)
    s.step({ throttle: 0, brake: 1, steer: 1 });
  assert.equal(s.player.incident, "low-side");
  assert.equal(s.player.fire, false);
  const x = s.player.x,
    z = s.player.z;
  for (let i = 0; i < 30; i++) s.step({ throttle: 1, brake: 0, steer: 0 });
  assert.ok(Math.hypot(s.player.x - x, s.player.z - z) > 0.5);
  assert.equal(s.player.speed, 0);
  for (let i = 0; i < 180; i++) s.step({ throttle: 0, brake: 0, steer: 0 });
  s.recover();
  assert.equal(s.player.incident, "none");
  assert.equal(s.player.slideSpeed, 0);
  assert.equal(s.player.penalty, 0);
  assert.equal(s.player.valid, false);
  s.reset("race");
  assert.equal(s.vehicle, "motorcycle");
  assert.equal(s.player.crashCount, 0);
});
test("abrupt rear-grip regain triggers high-side with assists off, severe impact alone can ignite", () => {
  const s = new Simulation();
  s.reset("practice", "motorcycle");
  s.phase = "racing";
  s.assists = false;
  Object.assign(s.player, {
    speed: 35,
    lean: 0.8,
    steer: -0.8,
    previousSlip: 0.9,
  });
  s.step({ throttle: 0, brake: 0, steer: -0.8 });
  assert.equal(s.player.incident, "high-side");
  assert.equal(s.player.fire, false);
  s.reset("race");
  s.phase = "racing";
  s.player.speed = 45;
  s.crash(s.player, 35);
  assert.equal(s.player.fire, true);
  const count = s.player.crashCount;
  s.crash(s.player, 40);
  assert.equal(s.player.crashCount, count);
  s.time += 2;
  s.recover();
  assert.equal(s.player.penalty, 5);
  assert.equal(s.player.fire, false);
});
test("motorcycle three-lap race and all AI complete using driving, with valid timing", () => {
  const s = new Simulation();
  s.reset("race", "motorcycle");
  for (let i = 0; i < 120 * 420 && s.phase !== "finished"; i++)
    s.step(s.aiInput(s.player));
  assert.equal(s.phase, "finished");
  assert.equal(s.player.laps, 4);
  assert.ok(s.player.best! > 50);
  assert.equal(s.player.crashCount, 0);
  assert.ok(s.player.progress >= LENGTH * 3 - 2);
  const ai = new Simulation();
  ai.reset("race", "motorcycle");
  for (
    let i = 0;
    i < 120 * 600 && !ai.drivers.slice(1).every((d) => d.finished);
    i++
  )
    ai.step({ throttle: 0, brake: 0, steer: 0 });
  assert.ok(ai.drivers.slice(1).every((d) => d.finished));
});
test("practice persists beyond three laps and pause freezes motorcycle fall travel", () => {
  const s = new Simulation();
  s.reset("practice", "motorcycle");
  for (let i = 0; i < 120 * 410; i++) s.step(s.aiInput(s.player));
  assert.equal(s.phase, "racing");
  assert.ok(s.player.laps >= 4);
  assert.ok(s.player.best! > 50);
  s.crash(s.player, 15);
  s.pause();
  const x = s.player.x;
  for (let i = 0; i < 100; i++) s.step({ throttle: 1, brake: 0, steer: 1 });
  assert.equal(s.player.x, x);
});
test("motorcycle GLB has independent pivots, correct scale, attached IK and grounded fall", async () => {
  const f = await readFile(
    new URL("../public/models/nr01.glb", import.meta.url),
  );
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength), "");
  for (const name of bikeRequired) assert.ok(scene.getObjectByName(name), name);
  scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(scene),
    size = bounds.getSize(new Vector3());
  assert.ok(size.z > 2 && size.z < 2.5);
  assert.ok(size.x < 1.1 && size.x > 0.75);
  assert.ok(size.y > 1.4 && size.y < 1.7);
  assert.ok(bounds.min.y > -0.02 && bounds.min.y < 0.04, "wheels on ground");
  assert.ok(f.byteLength < 1_000_000);
  const bike = new Group();
  bike.add(scene);
  configureBike(bike, scene);
  const s = new Simulation();
  s.reset("practice", "motorcycle");
  for (const lean of [-0.9, 0, 0.9]) {
    s.player.lean = lean;
    s.player.steer = -Math.sign(lean);
    s.player.speed = 30;
    bike.userData.simTime = 1;
    animateBike(bike, s.player, DT, 1, false, false, true);
    bike.updateMatrixWorld(true);
    const n = bike.userData.nodes;
    for (const side of ["L", "R"]) {
      const end = n[`Forearm_${side}`].localToWorld(new Vector3(0, 0.265, 0));
      const wrist = n[`Wrist_${side}`].getWorldPosition(new Vector3());
      assert.ok(end.distanceTo(wrist) < 0.006);
    }
    assert.ok(Math.abs(n.Body.rotation.z + lean) < 0.001);
  }
  s.phase = "racing";
  s.time = 2;
  s.crash(s.player, 10, "low-side");
  bike.userData.simTime = 4;
  animateBike(bike, s.player, DT, 4, false, false, true);
  bike.updateMatrixWorld(true);
  const rider = bike.userData.rider;
  const rb = new Box3().setFromObject(rider);
  assert.ok(rb.min.y >= 0.04 && rb.min.y < 0.08, `rider min y ${rb.min.y}`);
  assert.equal(
    bike.userData.nodes.Hand_L.parent,
    rider,
    "hands release bars on fall",
  );
  s.time = 4;
  s.recover();
  bike.userData.simTime = 4;
  animateBike(bike, s.player, DT, 4, false, false, true);
  assert.equal(
    bike.userData.nodes.Hand_L.parent,
    bike.userData.nodes.Handlebar,
  );
  let meshes = 0;
  scene.traverse((o) => {
    if (o instanceof Mesh) meshes++;
  });
  assert.ok(meshes <= 120, "bounded model draw calls");
});
