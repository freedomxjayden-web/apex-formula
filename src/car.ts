import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Driver } from "./simulation.ts";
import { clamp } from "./track.ts";

const wheels = ["FL", "FR", "RL", "RR"];
const paintCache = new Map<number, T.MeshPhysicalMaterial>();
function carbonTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#22272a";
  c.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4)
    for (let x = 0; x < 128; x += 4) {
      c.fillStyle = ((x + y) / 4) % 4 < 2 ? "#454b4c" : "#171c1e";
      c.fillRect(x, y, 3, 3);
    }
  const t = new T.CanvasTexture(canvas);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(6, 6);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class CarLibrary {
  private template: T.Group | null = null;
  status: "loading" | "ready" | "error" = "loading";
  async load() {
    this.status = "loading";
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}models/af07.glb`,
        { signal: AbortSignal.timeout(25000) },
      );
      if (!response.ok) throw new Error("車模載入失敗");
      const gltf = await new GLTFLoader().parseAsync(
        await response.arrayBuffer(),
        "",
      );
      for (const name of [
        "Body",
        "Helmet",
        "SteeringWheel",
        ...wheels.flatMap((w) => [`Steer_${w}`, `Spin_${w}`]),
      ]) {
        if (!gltf.scene.getObjectByName(name))
          throw new Error(`車模缺少動畫節點 ${name}`);
      }
      this.template = gltf.scene;
      const carbon = carbonTexture();
      this.template.traverse((object) => {
        if (!(object instanceof T.Mesh)) return;
        object.castShadow = true;
        object.receiveShadow = true;
        const material = object.material as T.MeshStandardMaterial;
        if (material.name === "CarbonWeave") {
          material.map = carbon;
          material.roughness = 0.43;
          material.metalness = 0.45;
        }
        material.envMapIntensity = 0.8;
      });
      // Merge static pieces PER animation node and material, never across pivots.
      // This keeps a detailed suspension/wing model within a practical draw budget.
      const partitions = [
        "Body",
        "Helmet",
        "SteeringWheel",
        ...wheels.map((w) => `Spin_${w}`),
      ];
      const roots = new Set(
        partitions.map((name) => this.template!.getObjectByName(name)!),
      );
      this.template.updateMatrixWorld(true);
      for (const name of partitions) {
        const root = this.template.getObjectByName(name)!;
        const inverse = root.matrixWorld.clone().invert();
        const groups = new Map<T.Material, T.Mesh[]>();
        root.traverse((o) => {
          if (!(o instanceof T.Mesh) || Array.isArray(o.material)) return;
          let ancestor = o.parent;
          while (ancestor && ancestor !== root) {
            if (roots.has(ancestor)) return;
            ancestor = ancestor.parent;
          }
          const list = groups.get(o.material) ?? [];
          list.push(o);
          groups.set(o.material, list);
        });
        for (const [material, meshes] of groups) {
          const parts = meshes.map((m) => {
            const g = m.geometry.index
              ? m.geometry.toNonIndexed()
              : m.geometry.clone();
            // Blender curve/mesh exports differ in UV presence. Only the carbon
            // uses UVs, generate deterministic object-space coordinates if absent.
            if (!g.attributes.uv) {
              const p = g.attributes.position,
                uv = new Float32Array(p.count * 2);
              for (let i = 0; i < p.count; i++) {
                uv[i * 2] = p.getX(i);
                uv[i * 2 + 1] = p.getZ(i);
              }
              g.setAttribute("uv", new T.BufferAttribute(uv, 2));
            }
            for (const key of Object.keys(g.attributes))
              if (!["position", "normal", "uv"].includes(key))
                g.deleteAttribute(key);
            return g.applyMatrix4(
              new T.Matrix4().multiplyMatrices(inverse, m.matrixWorld),
            );
          });
          const geometry = mergeGeometries(parts);
          parts.forEach((g) => g.dispose());
          if (!geometry) throw new Error("車模幾何合併失敗");
          const batch = new T.Mesh(geometry, material);
          batch.name = `Batch_${name}_${material.name}`;
          batch.castShadow = true;
          batch.receiveShadow = true;
          meshes.forEach((m) => m.removeFromParent());
          root.add(batch);
        }
      }
      this.status = "ready";
    } catch (error) {
      this.status = "error";
      throw error;
    }
  }
  create(color: number) {
    if (!this.template) throw new Error("車模尚未載入");
    const root = new T.Group();
    root.name = "AF07_RaceInstance";
    const model = this.template.clone(true);
    root.add(model);
    if (!paintCache.has(color))
      paintCache.set(
        color,
        new T.MeshPhysicalMaterial({
          name: "TeamPaint",
          color,
          metalness: 0.55,
          roughness: 0.27,
          clearcoat: 0.8,
          clearcoatRoughness: 0.2,
          envMapIntensity: 1,
        }),
      );
    model.traverse((o) => {
      if (
        o instanceof T.Mesh &&
        (o.material as T.Material).name === "TeamPaint"
      )
        o.material = paintCache.get(color)!;
    });
    root.userData.body = model.getObjectByName("Body");
    root.userData.helmet = model.getObjectByName("Helmet");
    root.userData.steering = model.getObjectByName("SteeringWheel");
    root.userData.wheels = wheels.map(
      (w) => model.getObjectByName(`Steer_${w}`)!,
    );
    root.userData.spins = wheels.map(
      (w) => model.getObjectByName(`Spin_${w}`)!,
    );
    root.userData.model = model;
    root.userData.bounce = 0;
    return root;
  }
}

export function animateCar(
  car: T.Group,
  d: Driver,
  dt: number,
  elapsed: number,
  cockpit: boolean,
  reduced: boolean,
  active: boolean,
) {
  const body = car.userData.body as T.Object3D;
  const wheels = car.userData.wheels as T.Object3D[],
    spins = car.userData.spins as T.Object3D[];
  // In local +Z-forward coordinates a driver's right turn is negative Y yaw.
  wheels[0].rotation.y = wheels[1].rotation.y = -d.steer * 0.43;
  for (const spin of spins)
    spin.rotation.x = (d.wheelTravel / 0.367) % (Math.PI * 2);
  const steering = car.userData.steering as T.Object3D;
  steering.rotation.z = d.steer * 1.2;
  const kerb =
    Math.abs(d.offset) > 8.2 && Math.abs(d.offset) < 9.6 && d.speed > 4;
  const bounce =
    active && kerb
      ? Math.sin(elapsed * 65) * 0.012 * Math.min(1, d.speed / 40)
      : 0;
  const pitch = reduced ? 0 : clamp(d.acceleration, -32, 15) * -0.00048;
  const roll = reduced ? 0 : -d.steer * 0.016 * Math.min(1, d.speed / 35);
  const smoothing = 1 - Math.exp(-dt * 12);
  body.rotation.x += (pitch - body.rotation.x) * smoothing;
  body.rotation.z += (roll - body.rotation.z) * smoothing;
  body.position.y = reduced ? 0 : bounce;
  (car.userData.helmet as T.Object3D).visible = !cockpit;
}
