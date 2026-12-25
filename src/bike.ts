import * as T from "three";
import type { Driver } from "./simulation.ts";
import { clamp } from "./track.ts";

export const bikePartitions = [
  "Body",
  "Fork",
  "Spin_F",
  "Spin_R",
  "SwingArm",
  "Handlebar",
  "Rider",
  "Helmet",
  ...["L", "R"].flatMap((s) =>
    ["Hand", "UpperArm", "Forearm", "Thigh", "Shin", "Foot", "Thumb", "Lever"]
      .map((n) => `${n}_${s}`)
      .concat([0, 1, 2, 3].map((i) => `Finger_${s}_${i}`)),
  ),
];
export const bikeRequired = [...bikePartitions, "Wrist_L", "Wrist_R"];
const up = new T.Vector3(0, 1, 0);
const zAxis = new T.Vector3(0, 0, 1);
const fallBounds = new T.Box3();
function segment(
  node: T.Object3D,
  start: T.Vector3,
  end: T.Vector3,
  length: number,
) {
  node.position.copy(start);
  const direction = end.clone().sub(start);
  node.quaternion.setFromUnitVectors(up, direction.clone().normalize());
  node.scale.set(1, direction.length() / length, 1);
}
/** Bend two articulated segments towards a stable anatomical pole. */
function solve(
  a: T.Vector3,
  b: T.Vector3,
  l1: number,
  l2: number,
  pole: T.Vector3,
) {
  const delta = b.clone().sub(a),
    distance = clamp(delta.length(), 0.02, l1 + l2 - 0.001);
  const direction = delta.normalize();
  const along = (l1 * l1 - l2 * l2 + distance * distance) / (2 * distance);
  pole.addScaledVector(direction, -pole.dot(direction)).normalize();
  return a
    .clone()
    .addScaledVector(direction, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
}
export function configureBike(root: T.Group, model: T.Group) {
  root.name = "NR01_RaceInstance";
  const nodes: Record<string, T.Object3D> = {};
  for (const name of bikeRequired) nodes[name] = model.getObjectByName(name)!;
  root.userData.nodes = nodes;
  root.userData.body = nodes.Body;
  root.userData.helmet = nodes.Helmet;
  root.userData.rider = nodes.Rider;
  root.userData.spins = [nodes.Spin_F, nodes.Spin_R];
  // Keep per-instance recovery state; geometry and normal materials stay shared.
  root.userData.visual = "normal";
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    const dash = new T.Mesh(
      new T.PlaneGeometry(0.139, 0.064),
      new T.MeshBasicMaterial({ map: texture }),
    );
    dash.position.set(0, 1.039, 0.529);
    dash.rotation.y = Math.PI;
    nodes.Body.add(dash);
    root.userData.dash = { canvas, texture, mesh: dash, last: -1 };
  }
}
export function animateBike(
  bike: T.Group,
  d: Driver,
  dt: number,
  elapsed: number,
  cockpit: boolean,
  reduced: boolean,
  active: boolean,
) {
  const n = bike.userData.nodes as Record<string, T.Object3D>;
  const body = n.Body,
    rider = n.Rider;
  if (bike.userData.fallen !== d.crashed) {
    for (const [suffix, side] of [
      ["L", 1],
      ["R", -1],
    ] as const) {
      if (d.crashed) {
        rider.add(n[`Hand_${suffix}`]);
        n[`Hand_${suffix}`].position.set(side * 0.32, 0.93, 0.3);
        rider.add(n[`Foot_${suffix}`]);
        n[`Foot_${suffix}`].position.set(side * 0.22, 0.355, -0.4);
      } else {
        n.Handlebar.add(n[`Hand_${suffix}`]);
        n[`Hand_${suffix}`].position.set(side * 0.29, 0, 0);
        body.add(n[`Foot_${suffix}`]);
        n[`Foot_${suffix}`].position.set(side * 0.22, 0.355, -0.4);
      }
    }
    bike.userData.fallen = d.crashed;
  }
  const age = Math.max(0, (bike.userData.simTime as number) - d.crashAt);
  const slide = d.crashed ? Math.min(1, age * 3) : 0;
  // Roll about the road contact plane. Positive physical lean is driver-left.
  body.rotation.z = d.crashed ? -d.crashSide * 1.38 * slide : -d.lean;
  body.rotation.x = d.crashed
    ? 0
    : clamp(-d.acceleration * 0.0022, -0.035, 0.045);
  const kerb = active && Math.abs(d.offset) > 8.2 && Math.abs(d.offset) < 9.6;
  const leanSin = Math.abs(Math.sin(d.lean)),
    leanCos = Math.cos(d.lean);
  const tyreLift = Math.max(
    ...[
      [0, 0.324],
      [0.06, 0.32],
      [0.102, 0.3],
      [0.12, 0.26],
    ].map(([x, r]) => x * leanSin + (r - 0.32) * leanCos),
  );
  body.position.y = d.crashed
    ? -0.15 * slide
    : tyreLift + (kerb && !reduced ? Math.sin(elapsed * 58) * 0.008 : 0);
  const forkSteer = -d.steer * (0.035 + 0.34 * (1 - clamp(d.speed / 16, 0, 1)));
  n.Fork.rotation.y = forkSteer;
  n.Handlebar.rotation.y = forkSteer;
  const compression = clamp(-d.acceleration * 0.0014, -0.018, 0.035);
  n.Fork.position.y = 0.32 - compression;
  n.SwingArm.rotation.x = clamp(d.acceleration * 0.0012, -0.025, 0.025);
  n.Spin_F.rotation.x = n.Spin_R.rotation.x =
    (d.wheelTravel / 0.324) % (Math.PI * 2);
  rider.position.set(
    clamp(d.lean * 0.12, -0.12, 0.12),
    Math.max(0, d.brake) * 0.04,
    -d.brake * 0.035,
  );
  rider.rotation.z = -d.lean * 0.1;
  rider.rotation.x = -d.brake * 0.09;
  // Separate controlled fall, not a full ragdoll: a short airborne high-side
  // arc and a bounded slide beside the machine, then settle on the ground.
  if (d.crashed) {
    const t = Math.min(age, 1.4),
      high = d.incident === "high-side";
    const flight = high ? Math.sin(Math.min(1, t / 1.1) * Math.PI) * 0.85 : 0;
    rider.position
      .set(
        d.crashSide * (0.25 + Math.min(age, 1.3) * 0.8),
        flight,
        -Math.min(age, 1.4) * 0.65,
      )
      .applyAxisAngle(zAxis, -body.rotation.z);
    rider.rotation.set(
      high ? Math.min(age, 1) * 0.7 : 0.12,
      0,
      -body.rotation.z - d.crashSide * 1.45 * slide,
    );
  }
  n.Helmet.visible = !cockpit || d.crashed;
  n.UpperArm_L.visible = n.UpperArm_R.visible = !cockpit || d.crashed;
  const dash = bike.userData.dash;
  if (dash && Math.floor(elapsed * 8) !== dash.last) {
    dash.last = Math.floor(elapsed * 8);
    const c = dash.canvas.getContext("2d") as CanvasRenderingContext2D;
    c.fillStyle = "#071718";
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = "#b9d88c";
    c.fillRect(12, 10, Math.min(230, 30 + ((d.speed % 15) / 15) * 200), 6);
    c.fillStyle = "#f3f0d4";
    c.font = "bold 68px monospace";
    c.textAlign = "left";
    c.fillText(String(Math.round(d.speed * 3.6)).padStart(3, "0"), 10, 86);
    c.fillStyle = "#f95e40";
    c.font = "bold 60px monospace";
    c.fillText(
      d.speed < 0.5 ? "N" : String(Math.min(6, Math.floor(d.speed / 15) + 1)),
      202,
      86,
    );
    c.fillStyle = "#9faea1";
    c.font = "14px monospace";
    c.fillText("NR-01     KM/H     GEAR", 10, 113);
    dash.texture.needsUpdate = true;
  }
  // The virtual eye sits just behind the physical head to include the dash.
  // Hide only the torso shell in first person; articulated arms stay visible.
  for (const child of rider.children)
    if (child instanceof T.Mesh) child.visible = !cockpit || d.crashed;
  n.Helmet.rotation.y = d.crashed ? 0 : clamp(d.lean * 0.1, -0.12, 0.12);
  n.Helmet.rotation.x = d.crashed ? 0 : d.brake * 0.06;
  n.Lever_R.rotation.y = d.brake * 0.24;
  n.Lever_L.rotation.y = 0;
  n.Hand_R.rotation.x = -d.throttle * 0.13;
  // Hands follow the bar with natural finger flex; IK shoulders follow torso.
  for (const side of ["L", "R"]) {
    for (let i = 0; i < 4; i++)
      n[`Finger_${side}_${i}`].rotation.x =
        side === "R" && i < 2 ? -d.brake * 0.32 : 0;
  }
  body.updateWorldMatrix(true, true);
  for (const [suffix, side] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const shoulder = new T.Vector3(side * 0.15, 1.22, 0.12);
    const wrist = rider.worldToLocal(
      n[`Wrist_${suffix}`].getWorldPosition(new T.Vector3()),
    );
    const elbow = solve(
      shoulder,
      wrist,
      0.29,
      0.265,
      new T.Vector3(side, -0.4, -0.2),
    );
    segment(n[`UpperArm_${suffix}`], shoulder, elbow, 0.29);
    segment(n[`Forearm_${suffix}`], elbow, wrist, 0.265);
    const hip = new T.Vector3(side * 0.095, 0.99, -0.4);
    const ankle = rider.worldToLocal(
      n[`Foot_${suffix}`].localToWorld(new T.Vector3(0, 0.045, -0.03)),
    );
    const knee = solve(
      hip,
      ankle,
      0.44,
      0.43,
      new T.Vector3(side * (1 + Math.max(0, side * d.lean) * 2), 0.1, 1.6),
    );
    segment(n[`Thigh_${suffix}`], hip, knee, 0.44);
    segment(n[`Shin_${suffix}`], knee, ankle, 0.43);
    const shift = bike.userData.shiftAt ?? -10;
    const gear = Math.min(6, Math.floor(d.speed / 15) + 1);
    if (bike.userData.gear !== gear) {
      bike.userData.gear = gear;
      bike.userData.shiftAt = elapsed;
    }
    n[`Foot_${suffix}`].rotation.x =
      suffix === "L" ? Math.max(0, 1 - (elapsed - shift) / 0.16) * 0.13 : 0;
  }
  if (d.crashed) {
    // Settle the posed rider on the actual ground, including the flight arc.
    rider.updateWorldMatrix(true, true);
    fallBounds.setFromObject(rider);
    const flight =
      d.incident === "high-side"
        ? Math.sin(Math.min(1, age / 1.1) * Math.PI) * 0.85
        : 0;
    const lift = new T.Vector3(
      0,
      0.055 + flight - fallBounds.min.y,
      0,
    ).applyAxisAngle(zAxis, -body.rotation.z);
    rider.position.add(lift);
  }
  const visual =
    d.fire && d.crashed
      ? "char"
      : d.protectedUntil > bike.userData.simTime
        ? "ghost"
        : "normal";
  if (bike.userData.visual !== visual) {
    bike.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      if (!o.userData.originalMaterial)
        o.userData.originalMaterial = o.material;
      if (o.userData.effectMaterial) {
        o.userData.effectMaterial.dispose();
        delete o.userData.effectMaterial;
      }
      if (visual === "normal") o.material = o.userData.originalMaterial;
      else {
        const m = (
          o.userData.originalMaterial as T.MeshStandardMaterial
        ).clone();
        if (visual === "ghost") {
          m.transparent = true;
          m.opacity = 0.4;
        } else m.color.multiplyScalar(0.24);
        o.material = m;
        o.userData.effectMaterial = m;
      }
    });
    bike.userData.visual = visual;
  }
}
