import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bikePartitions, bikeRequired, configureBike } from "./bike.ts";
import type { Vehicle } from "./simulation.ts";
import type { Driver } from "./simulation.ts";
import { clamp } from "./track.ts";

const wheels = ["FL", "FR", "RL", "RR"];
const paintCache = new Map<number, T.MeshPhysicalMaterial>();
function carbonTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#25292c";
  c.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4)
    for (let x = 0; x < 128; x += 4) {
      c.fillStyle = ((x + y) / 4) % 4 < 2 ? "#313639" : "#202528";
      c.fillRect(x, y, 3, 3);
    }
  const t = new T.CanvasTexture(canvas);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(14, 14);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class CarLibrary {
  vehicle: Vehicle;
  constructor(vehicle: Vehicle = "formula") {
    this.vehicle = vehicle;
  }
  private template: T.Group | null = null;
  status: "loading" | "ready" | "error" = "loading";
  async load(onProgress: (fraction: number) => void = () => {}) {
    this.status = "loading";
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}models/${this.vehicle === "motorcycle" ? "nr01" : "af07-driver"}.glb`,
        { signal: AbortSignal.timeout(90000) },
      );
      if (!response.ok) throw new Error("車模載入失敗");
      let buffer: ArrayBuffer;
      if (response.body) {
        const reader = response.body.getReader(),
          chunks: Uint8Array[] = [];
        const total = Number(response.headers.get("content-length")) || 0;
        let loaded = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            loaded += value.byteLength;
            if (total) onProgress(Math.min(0.98, loaded / total));
          }
        } finally {
          reader.releaseLock();
        }
        const bytes = new Uint8Array(loaded);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        buffer = bytes.buffer;
      } else buffer = await response.arrayBuffer();
      const gltf = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(buffer, "");
      for (const name of this.vehicle === "motorcycle"
        ? bikeRequired
        : [
            "Body",
            "Helmet",
            "SteeringWheel",
            "Hand_L",
            "Hand_R",
            "Wrist_L",
            "Wrist_R",
            "UpperArm_L",
            "UpperArm_R",
            "Forearm_L",
            "Forearm_R",
            "FrontAero",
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
          material.color.setHex(0xb0b6ba);
          material.roughness = 0.43;
          material.metalness = 0.45;
        }
        material.envMapIntensity = 0.8;
      });
      // Merge static pieces PER animation node and material, never across pivots.
      // This keeps a detailed suspension/wing model within a practical draw budget.
      const partitions =
        this.vehicle === "motorcycle"
          ? bikePartitions
          : [
              "Body",
              "Helmet",
              "SteeringWheel",
              "FrontAero",
              "Hand_L",
              "Hand_R",
              "UpperArm_L",
              "UpperArm_R",
              "Forearm_L",
              "Forearm_R",
              ...["L", "R"].flatMap((s) =>
                [0, 1, 2, 3].map((i) => `Finger_${s}_${i}`),
              ),
              "Thumb_L",
              "Thumb_R",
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
            // Meshopt quantizes attributes into normalized integer arrays.
            // Convert to floats before baking transforms or mixing UV sources.
            for (const key of ["position", "normal", "uv"]) {
              const a = g.getAttribute(key);
              if (!a) continue;
              const values = new Float32Array(a.count * a.itemSize);
              for (let i = 0; i < a.count; i++) {
                values[i * a.itemSize] = a.getX(i);
                values[i * a.itemSize + 1] = a.getY(i);
                if (a.itemSize > 2) values[i * a.itemSize + 2] = a.getZ(i);
              }
              g.setAttribute(key, new T.BufferAttribute(values, a.itemSize));
            }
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
      onProgress(1);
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
    if (this.vehicle === "motorcycle") {
      configureBike(root, model);
      return root;
    }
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
    root.userData.frontAero = model.getObjectByName("FrontAero");
    root.userData.driverRig = ["L", "R"].map((side, i) => ({
      side: i === 0 ? 1 : -1,
      upper: model.getObjectByName(`UpperArm_${side}`)!,
      fore: model.getObjectByName(`Forearm_${side}`)!,
      wrist: model.getObjectByName(`Wrist_${side}`)!,
      index: model.getObjectByName(`Finger_${side}_0`)!,
    }));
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
  const rig = car.userData.driverRig as
    | {
        side: number;
        upper: T.Object3D;
        fore: T.Object3D;
        wrist: T.Object3D;
        index: T.Object3D;
      }[]
    | undefined;
  if (rig) {
    // Solve two-segment arm in Body coordinates. Hands remain parented to the
    // wheel, preventing grip drift, while shoulder/elbow joints reach wrists.
    body.updateWorldMatrix(true, true);
    for (const arm of rig) {
      const target = body.worldToLocal(
        arm.wrist.getWorldPosition(new T.Vector3()),
      );
      const shoulder = new T.Vector3(arm.side * 0.145, 0.605, -0.22);
      const delta = target.clone().sub(shoulder),
        distance = clamp(delta.length(), 0.04, 0.409),
        direction = delta.normalize();
      const upperLength = 0.205,
        foreLength = 0.215;
      const along =
        (upperLength ** 2 - foreLength ** 2 + distance ** 2) / (2 * distance);
      const height = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
      const pole = new T.Vector3(arm.side * 0.8, -1, -0.15);
      pole.addScaledVector(direction, -pole.dot(direction)).normalize();
      const elbow = shoulder
        .clone()
        .addScaledVector(direction, along)
        .addScaledVector(pole, height);
      arm.upper.position.copy(shoulder);
      arm.upper.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        elbow.clone().sub(shoulder).normalize(),
      );
      arm.fore.position.copy(elbow);
      arm.fore.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        target.clone().sub(elbow).normalize(),
      );
      arm.upper.scale.y = shoulder.distanceTo(elbow) / 0.205;
      arm.fore.scale.y = target.distanceTo(elbow) / 0.215;
      const gear =
        d.speed < 15
          ? 1
          : d.speed < 27
            ? 2
            : d.speed < 39
              ? 3
              : d.speed < 50
                ? 4
                : d.speed < 61
                  ? 5
                  : d.speed < 72
                    ? 6
                    : d.speed < 82
                      ? 7
                      : 8;
      if (car.userData.lastGear !== gear) {
        car.userData.shiftAt = elapsed;
        car.userData.lastGear = gear;
      }
      const shift = Math.max(
        0,
        1 - (elapsed - (car.userData.shiftAt ?? -10)) / 0.15,
      );
      arm.index.rotation.y = arm.side * shift * 0.13;
    }
    const helmet = car.userData.helmet as T.Object3D;
    helmet.rotation.z = reduced ? 0 : clamp(d.yawRate * 0.025, -0.035, 0.035);
    helmet.rotation.x = reduced
      ? 0
      : clamp(-d.acceleration * 0.0004, -0.012, 0.025);
  }
  if (car.userData.frontAero)
    (car.userData.frontAero as T.Object3D).visible =
      !d.crashed && d.damage < 0.65;
  // Ghost protection and charred material are per-instance, never shared paint.
  const visual = d.crashed
    ? "crashed"
    : d.protectedUntil > 0 && car.userData.simTime < d.protectedUntil
      ? "ghost"
      : "normal";
  if (car.userData.visual !== visual) {
    car.traverse((o) => {
      if (o instanceof T.Mesh) {
        if (!o.userData.originalMaterial)
          o.userData.originalMaterial = o.material;
        if (visual === "normal") o.material = o.userData.originalMaterial;
        else {
          const m = (
            o.userData.originalMaterial as T.MeshStandardMaterial
          ).clone();
          m.transparent = visual === "ghost";
          m.opacity = visual === "ghost" ? 0.42 : 1;
          if (visual === "crashed") m.color.multiplyScalar(0.18);
          o.material = m;
        }
        if (o.userData.effectMaterial) {
          (o.userData.effectMaterial as T.Material).dispose();
          delete o.userData.effectMaterial;
        }
        if (visual !== "normal") o.userData.effectMaterial = o.material;
      }
    });
    car.userData.visual = visual;
  }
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
