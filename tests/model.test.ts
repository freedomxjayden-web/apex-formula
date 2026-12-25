import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Box3, Vector3, Mesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

test("NIGHTFALL export has low modern proportions, four independently animated wheels and mostly dark bodywork", async () => {
  const file = await readFile(
    new URL("../public/models/af07-nightfall.glb", import.meta.url),
  );
  const buffer = file.buffer.slice(
    file.byteOffset,
    file.byteOffset + file.byteLength,
  );
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(buffer, "");
  scene.updateMatrixWorld(true);
  const size = new Box3().setFromObject(scene, true).getSize(new Vector3());
  assert.ok(
    size.y < 1.18 && size.y > 1,
    "low 1.1 m silhouette must not regress to the tall old model",
  );
  assert.ok(size.x >= 1.98 && size.x < 2.1);
  assert.ok(size.z > 5.2 && size.z < 5.8);
  for (const key of ["Body", "Helmet", "SteeringWheel"])
    assert.ok(scene.getObjectByName(key), key);
  for (const key of ["FL", "FR", "RL", "RR"]) {
    const steering = scene.getObjectByName(`Steer_${key}`)!,
      spin = scene.getObjectByName(`Spin_${key}`)!;
    assert.ok(steering && spin);
    assert.equal(spin.parent, steering);
    assert.ok(Math.abs(steering.position.y - 0.37) < 0.001);
  }
  const front = scene.getObjectByName("Steer_FL")!,
    rear = scene.getObjectByName("Steer_RL")!;
  assert.ok(Math.abs(front.position.z - rear.position.z - 3.53) < 0.01);
  assert.ok(scene.getObjectByName("SM_DownwashSidepod"));
  assert.ok(scene.getObjectByName("SM_SpoonRearWing_0"));
  assert.ok(scene.getObjectByName("SM_RecessedSidepodDuct"));
  let dark = 0,
    accent = 0;
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const materials = Array.isArray(o.material) ? o.material : [o.material];
    const count =
      o.geometry.index?.count ?? o.geometry.attributes.position.count;
    if (
      materials.some((m) =>
        [
          "CarbonWeave",
          "SatinGraphite",
          "CockpitBlack",
          "SlickRubber",
        ].includes(m.name),
      )
    )
      dark += count;
    if (materials.some((m) => m.name === "TeamPaint")) accent += count;
  });
  assert.ok(
    dark > accent * 5,
    "dark carbon body must dominate the red accent panels",
  );
  assert.ok(
    file.byteLength < 900000,
    "compressed model must stay practical for mobile loading",
  );
});
