import { CatmullRomCurve3, Vector3 } from "three";

export const HALF_WIDTH = 8.5;
export const WALL = 18;
export const SAMPLE_COUNT = 1600;
export const wrap = (n: number, length: number) =>
  ((n % length) + length) % length;
export const clamp = (n: number, a: number, b: number) =>
  Math.max(a, Math.min(b, n));
export const angleDiff = (a: number, b: number) =>
  Math.atan2(Math.sin(a - b), Math.cos(a - b));

const anchors = [
  [-190, 170],
  [-190, 40],
  [-185, -120],
  [-145, -240],
  [-35, -280],
  [95, -245],
  [140, -155],
  [85, -80],
  [170, -5],
  [260, -70],
  [310, 0],
  [270, 125],
  [145, 170],
  [80, 265],
  [-35, 235],
  [-85, 160],
];
export const curve = new CatmullRomCurve3(
  anchors.map(([x, z]) => new Vector3(x * 1.25, 0, z * 1.25)),
  true,
  "centripetal",
);
curve.arcLengthDivisions = 5000;
export const LENGTH = curve.getLength();
export const samples = Array.from({ length: SAMPLE_COUNT }, (_, i) => {
  // The spline's first control point is a corner. Put the timing line 90 m
  // down the long straight so the grid, launch and first braking zone are fair.
  const u = wrap(i / SAMPLE_COUNT + 90 / LENGTH, 1);
  const p = curve.getPointAt(u);
  const t = curve.getTangentAt(u);
  return { x: p.x, z: p.z, tx: t.x, tz: t.z, heading: Math.atan2(t.x, t.z) };
});

export function at(distance: number, offset = 0) {
  const n = (wrap(distance, LENGTH) / LENGTH) * SAMPLE_COUNT;
  const i = Math.floor(n),
    f = n - i;
  const a = samples[i],
    b = samples[(i + 1) % SAMPLE_COUNT];
  const heading = a.heading + angleDiff(b.heading, a.heading) * f;
  return {
    x: a.x + (b.x - a.x) * f + Math.cos(heading) * offset,
    z: a.z + (b.z - a.z) * f - Math.sin(heading) * offset,
    heading,
  };
}

export function nearest(x: number, z: number, hint?: number) {
  let best = 0,
    dist = Infinity;
  const center =
    hint === undefined
      ? 0
      : Math.round((wrap(hint, LENGTH) / LENGTH) * SAMPLE_COUNT);
  const range = hint === undefined ? SAMPLE_COUNT : 65;
  for (let j = hint === undefined ? 0 : -range; j < range; j++) {
    const i = wrap(center + j, SAMPLE_COUNT),
      p = samples[i];
    const d = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d < dist) {
      dist = d;
      best = i;
    }
  }
  const a = samples[best],
    b = samples[(best + 1) % SAMPLE_COUNT];
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const t = clamp(
    ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz),
    0,
    1,
  );
  const px = a.x + dx * t,
    pz = a.z + dz * t;
  return {
    distance: wrap(((best + t) / SAMPLE_COUNT) * LENGTH, LENGTH),
    offset: (x - px) * a.tz - (z - pz) * a.tx,
    heading: a.heading,
    x: px,
    z: pz,
    separation: Math.hypot(x - px, z - pz),
  };
}

export function cornerSpeed(distance: number) {
  let maxCurve = 0.001;
  for (let d = 0; d < 50; d += 10) {
    maxCurve = Math.max(
      maxCurve,
      Math.abs(
        angleDiff(at(distance + d + 12).heading, at(distance + d).heading),
      ) / 12,
    );
  }
  return clamp(Math.sqrt(20 / maxCurve), 19, 89);
}

export const mapBounds = samples.reduce(
  (b, p) => ({
    minX: Math.min(b.minX, p.x),
    maxX: Math.max(b.maxX, p.x),
    minZ: Math.min(b.minZ, p.z),
    maxZ: Math.max(b.maxZ, p.z),
  }),
  { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
);
