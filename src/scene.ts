import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  at,
  samples,
  LENGTH,
  SAMPLE_COUNT,
  HALF_WIDTH,
  WALL,
  nearest,
} from "./track.ts";
import type { Simulation } from "./simulation.ts";

const dummy = new T.Object3D();
const materialCache = new Map<string, T.MeshStandardMaterial>();
function mat(color: number, roughness = 0.65, metalness = 0) {
  const key = `${color}/${roughness}/${metalness}`;
  if (!materialCache.has(key))
    materialCache.set(
      key,
      new T.MeshStandardMaterial({ color, roughness, metalness }),
    );
  return materialCache.get(key)!;
}
function box(
  parent: T.Object3D,
  w: number,
  h: number,
  d: number,
  color: number,
  x: number,
  y: number,
  z: number,
  metallic = false,
) {
  const mesh = new T.Mesh(
    new T.BoxGeometry(w, h, d),
    mat(color, metallic ? 0.3 : 0.8, metallic ? 0.35 : 0),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function tube(
  parent: T.Object3D,
  points: number[][],
  radius: number,
  color: number,
) {
  const path = new T.CatmullRomCurve3(
    points.map((p) => new T.Vector3(...(p as [number, number, number]))),
  );
  const mesh = new T.Mesh(
    new T.TubeGeometry(path, 16, radius, 6, false),
    mat(color, 0.4, 0.5),
  );
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function label(
  text: string,
  foreground = "#fff8ed",
  background = "#182321",
  size = 256,
  aspect = 2,
) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(size * aspect);
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = foreground;
  ctx.font = `900 italic ${size * 0.43}px Arial`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, size / 2, canvas.width * 0.92);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

// Batch static parts by material: the grandstand seats and car body should not each
// require hundreds of separate GPU submissions. Wheels retain independent steering.
function mergeStatic(root: T.Object3D) {
  root.updateMatrixWorld(true);
  const groups = new Map<string, T.Mesh[]>();
  const inverse = root.matrixWorld.clone().invert();
  root.traverse((object) => {
    if (
      !(object instanceof T.Mesh) ||
      object instanceof T.InstancedMesh ||
      Array.isArray(object.material) ||
      object.material.transparent
    )
      return;
    for (let p: T.Object3D | null = object; p; p = p.parent) {
      if (p.userData.dynamic) return;
      if (p === root) break;
    }
    const key = [
      object.material.uuid,
      object.castShadow,
      object.receiveShadow,
      !!object.geometry.index,
      Object.keys(object.geometry.attributes).sort().join(","),
    ].join("/");
    const list = groups.get(key) ?? [];
    list.push(object);
    groups.set(key, list);
  });
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const transformed = meshes.map((mesh) =>
      mesh.geometry
        .clone()
        .applyMatrix4(
          new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld),
        ),
    );
    const geometry = mergeGeometries(transformed);
    transformed.forEach((g) => g.dispose());
    if (!geometry) continue;
    const merged = new T.Mesh(geometry, meshes[0].material);
    merged.castShadow = meshes[0].castShadow;
    merged.receiveShadow = meshes[0].receiveShadow;
    root.add(merged);
    const disposed = new Set<T.BufferGeometry>();
    for (const mesh of meshes) {
      mesh.removeFromParent();
      if (!disposed.has(mesh.geometry)) {
        mesh.geometry.dispose();
        disposed.add(mesh.geometry);
      }
    }
  }
}

export function makeCar(color: number, id: number) {
  const group = new T.Group();
  const dark = 0x151b1d,
    white = 0xf6f2e7;
  box(group, 1.9, 0.16, 4.5, dark, 0, 0.3, -0.12);
  // Sculpted body cross sections, with a long, narrow front nose.
  const sections = [
    [-2.1, 0.44, 0.5],
    [-1.55, 0.55, 0.95],
    [-0.75, 0.57, 1.22],
    [0.25, 0.43, 0.95],
    [1.3, 0.25, 0.68],
    [2.3, 0.18, 0.46],
  ];
  const vertices: number[] = [],
    indices: number[] = [];
  sections.forEach(([z, w, h]) =>
    vertices.push(-w, 0.35, z, w, 0.35, z, w * 0.78, h, z, -w * 0.78, h, z),
  );
  for (let i = 0; i < sections.length - 1; i++)
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j,
        b = i * 4 + ((j + 1) % 4),
        c = b + 4,
        d = a + 4;
      indices.push(a, b, d, b, c, d);
    }
  indices.push(0, 3, 1, 1, 3, 2, 20, 21, 23, 21, 22, 23);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const shell = new T.Mesh(geo, mat(color, 0.3, 0.35));
  shell.castShadow = true;
  group.add(shell);
  // Sidepods taper into the rear floor.
  for (const side of [-1, 1]) {
    const pod = box(
      group,
      0.62,
      0.44,
      1.75,
      color,
      side * 0.8,
      0.56,
      -0.52,
      true,
    );
    pod.rotation.y = side * -0.1;
    box(group, 0.45, 0.1, 0.65, dark, side * 0.8, 0.81, 0.09);
    box(group, 0.58, 0.025, 1.03, white, side * 0.8, 0.8, -0.62);
    for (const z of [-1.58, 1.55]) {
      tube(
        group,
        [
          [side * 0.3, 0.4, z - 0.3],
          [side * 1.38, 0.47, z],
        ],
        0.035,
        dark,
      );
      tube(
        group,
        [
          [side * 0.3, 0.6, z + 0.3],
          [side * 1.38, 0.47, z],
        ],
        0.035,
        dark,
      );
    }
  }
  const cockpit = new T.Mesh(new T.SphereGeometry(0.45, 16, 10), mat(dark));
  cockpit.scale.set(0.85, 0.37, 1.35);
  cockpit.position.set(0, 0.99, -0.03);
  group.add(cockpit);
  const helmet = new T.Mesh(
    new T.SphereGeometry(0.235, 20, 12),
    mat(0xf7e7aa, 0.27, 0.15),
  );
  helmet.userData.dynamic = true;
  group.userData.helmet = helmet;
  helmet.position.set(0, 1.13, -0.2);
  group.add(helmet);
  box(group, 0.36, 0.085, 0.21, dark, 0, 1.16, -0.025);
  tube(
    group,
    [
      [-0.4, 1.05, -0.5],
      [-0.46, 1.44, -0.12],
      [0, 1.47, 0.54],
      [0.46, 1.44, -0.12],
      [0.4, 1.05, -0.5],
    ],
    0.055,
    dark,
  );
  tube(
    group,
    [
      [0, 0.85, 0.83],
      [0, 1.47, 0.54],
    ],
    0.043,
    dark,
  );
  box(group, 0.4, 0.35, 0.6, color, 0, 1.13, -1.05, true);
  box(group, 0.22, 0.02, 0.3, dark, 0, 1.32, -0.95);
  // Multi-element wings and end plates.
  for (let i = 0; i < 3; i++) {
    box(
      group,
      3.05,
      0.055,
      0.19,
      i === 0 ? color : dark,
      0,
      0.27 + i * 0.065,
      2.25 - i * 0.2,
      true,
    );
    box(
      group,
      2.55,
      0.07,
      0.22,
      i === 2 ? dark : color,
      0,
      1.1 + i * 0.13,
      -2.15 - i * 0.13,
      true,
    );
  }
  for (const side of [-1, 1]) {
    box(group, 0.055, 0.36, 0.91, color, side * 1.5, 0.38, 2.12, true);
    box(group, 0.065, 0.64, 0.8, color, side * 1.25, 1.17, -2.22, true);
    box(group, 0.07, 0.7, 0.14, dark, side * 0.52, 0.77, -2.15);
  }
  box(group, 0.15, 0.12, 0.1, 0xff2f1d, 0, 0.48, -2.4);
  const wheels: T.Group[] = [];
  const tireGeo = new T.CylinderGeometry(0.48, 0.48, 0.48, 24);
  const rimGeo = new T.CylinderGeometry(0.26, 0.26, 0.495, 16);
  const ringGeo = new T.TorusGeometry(0.36, 0.016, 4, 28);
  for (const z of [1.5, -1.6])
    for (const side of [-1, 1]) {
      const wheel = new T.Group();
      wheel.position.set(side * 1.28, 0.49, z);
      wheel.userData.dynamic = true;
      const tire = new T.Mesh(tireGeo, mat(0x171b1b, 0.96));
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      wheel.add(tire);
      const rim = new T.Mesh(rimGeo, mat(0x444b4b, 0.45, 0.7));
      rim.rotation.z = Math.PI / 2;
      wheel.add(rim);
      for (const x of [-0.246, 0.246]) {
        const ring = new T.Mesh(ringGeo, mat(0xe8bf41, 0.75));
        ring.rotation.y = Math.PI / 2;
        ring.position.x = x;
        wheel.add(ring);
      }
      group.add(wheel);
      wheels.push(wheel);
    }
  const number = new T.Mesh(
    new T.PlaneGeometry(0.28, 0.5),
    new T.MeshBasicMaterial({
      map: label(
        String(id === 0 ? "07" : id * 9 + 11),
        "#fff9ed",
        "#e83e25",
        128,
        0.56,
      ),
    }),
  );
  number.rotation.x = -Math.PI / 2;
  number.position.set(0, 0.79, 0.9);
  group.add(number);
  group.userData.wheels = wheels;
  mergeStatic(group);
  return group;
}

function asphaltTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!,
    data = ctx.createImageData(256, 256);
  let seed = 713;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = 77 + (seed % 24);
    data.data[i] = v;
    data.data[i + 1] = v + 2;
    data.data[i + 2] = v + 1;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(2, 100);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function ribbon(
  from: number,
  to: number,
  height: number,
  material: T.Material,
  step = 1,
) {
  const positions: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  const count = Math.ceil(SAMPLE_COUNT / step);
  for (let i = 0; i <= count; i++) {
    const distance = (i / count) * LENGTH;
    for (const offset of [from, to]) {
      const p = at(distance, offset);
      positions.push(p.x, height, p.z);
      uv.push(offset / (to - from), i / count);
    }
    if (i < count) {
      const k = i * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

export class World {
  renderer: T.WebGLRenderer;
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(49, 1, 0.15, 2600);
  cars: T.Group[] = [];
  sun = new T.DirectionalLight(0xfff2d5, 3.1);
  cockpit = false;
  reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  quality = "high";
  private cameraReady = false;
  private cameraTarget = new T.Vector3();
  private carShadow: T.Group;
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.scene.background = new T.Color(0xc2d8df);
    this.scene.fog = new T.Fog(0xc2d8df, 650, 1900);
    this.scene.add(new T.HemisphereLight(0xe8f1ff, 0x6a7043, 2.1));
    this.sun.position.set(-100, 160, 110);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -85;
    this.sun.shadow.camera.right = 85;
    this.sun.shadow.camera.top = 85;
    this.sun.shadow.camera.bottom = -85;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 450;
    this.sun.shadow.normalBias = 0.08;
    this.sun.shadow.bias = -0.00012;
    this.scene.add(this.sun, this.sun.target);
    const ground = new T.Mesh(new T.PlaneGeometry(7000, 7000), mat(0x879263));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.scene.add(ribbon(-WALL, WALL, 0.005, mat(0xb8ac86)));
    this.scene.add(
      ribbon(-HALF_WIDTH - 3, HALF_WIDTH + 3, 0.012, mat(0x939b68)),
    );
    this.scene.add(
      ribbon(
        -HALF_WIDTH,
        HALF_WIDTH,
        0.025,
        new T.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.96 }),
      ),
    );
    this.scene.add(
      ribbon(-HALF_WIDTH - 0.12, -HALF_WIDTH + 0.03, 0.035, mat(0xf0efde)),
    );
    this.scene.add(
      ribbon(HALF_WIDTH - 0.03, HALF_WIDTH + 0.12, 0.035, mat(0xf0efde)),
    );
    this.kerbs();
    this.barriers();
    this.pit();
    this.landscape();
    this.signage();
    mergeStatic(this.scene);
    this.carShadow = new T.Group();
    this.scene.add(this.carShadow);
    this.resize();
  }
  kerbs() {
    const count = 640;
    for (const side of [-1, 1]) {
      const red = new T.InstancedMesh(
        new T.BoxGeometry(0.85, 0.09, LENGTH / count + 0.1),
        mat(0xd74a32),
        count / 2,
      );
      const white = new T.InstancedMesh(red.geometry, mat(0xf0ede0), count / 2);
      for (let i = 0; i < count; i++) {
        const p = at(((i + 0.5) / count) * LENGTH, side * (HALF_WIDTH + 0.42));
        dummy.position.set(p.x, 0.04, p.z);
        dummy.rotation.set(0, p.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        (i % 2 === 0 ? red : white).setMatrixAt(
          Math.floor(i / 2),
          dummy.matrix,
        );
      }
      this.scene.add(red, white);
    }
  }
  barriers() {
    const count = 430;
    for (const side of [-1, 1]) {
      const mesh = new T.InstancedMesh(
        new T.BoxGeometry(0.5, 1.15, LENGTH / count + 0.15),
        mat(0xe5e3d7),
        count,
      );
      mesh.receiveShadow = true;
      const stripe = new T.InstancedMesh(
        new T.BoxGeometry(0.52, 0.3, LENGTH / count + 0.16),
        mat(0x355b50),
        count,
      );
      for (let i = 0; i < count; i++) {
        const p = at(((i + 0.5) / count) * LENGTH, side * WALL);
        dummy.position.set(p.x, 0.58, p.z);
        dummy.rotation.set(0, p.heading, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        dummy.position.y = 0.88;
        dummy.updateMatrix();
        stripe.setMatrixAt(i, dummy.matrix);
      }
      this.scene.add(mesh, stripe);
    }
    // Lightweight catch fencing, instanced around the circuit.
    const posts = new T.InstancedMesh(
      new T.BoxGeometry(0.09, 3.5, 0.09),
      mat(0x7f8984, 0.5, 0.6),
      320,
    );
    for (let i = 0; i < 320; i++) {
      const p = at((i / 160) * LENGTH, (i < 160 ? -1 : 1) * (WALL + 0.35));
      dummy.position.set(p.x, 1.8, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(posts);
    const fenceMaterial = new T.MeshStandardMaterial({
      color: 0x9aa7a0,
      transparent: true,
      opacity: 0.13,
      side: T.DoubleSide,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const positions: number[] = [],
        indexes: number[] = [];
      for (let i = 0; i <= 320; i++) {
        const p = at((i / 320) * LENGTH, side * (WALL + 0.35));
        positions.push(p.x, 1.1, p.z, p.x, 3.4, p.z);
        if (i < 320) {
          const n = i * 2;
          indexes.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      g.setIndex(indexes);
      g.computeVertexNormals();
      this.scene.add(new T.Mesh(g, fenceMaterial));
    }
  }
  pit() {
    const base = at(60);
    const pit = new T.Group();
    pit.position.set(base.x, 0, base.z);
    pit.rotation.y = base.heading;
    this.scene.add(pit);
    box(pit, 12, 0.08, 175, 0x82877d, 27, 0.01, 0);
    box(pit, 17, 6.8, 140, 0xd8d5c6, 45, 3.4, 0);
    box(pit, 18, 0.45, 145, 0xf2eee0, 45, 7, 0);
    box(pit, 1.3, 1.4, 140, 0x20473e, 35.8, 5.4, 0);
    for (let i = 0; i < 10; i++) {
      box(pit, 0.1, 3.3, 10, 0x263c3a, 36.42, 2, -62 + i * 14);
      box(pit, 0.15, 1, 2, 0xd9452e, 36.3, 4.7, -62 + i * 14);
      box(pit, 0.1, 1.2, 12, 0x637c77, 36.4, 6, -62 + i * 14);
    }
    for (let i = 0; i < 8; i++) {
      const d = -8 - Math.floor(i / 2) * 9,
        p = at(d, i % 2 === 0 ? -2.6 : 2.6);
      const grid = new T.Group();
      grid.position.set(p.x, 0.043, p.z);
      grid.rotation.y = p.heading;
      box(grid, 2.9, 0.012, 0.1, 0xe6dfca, 0, 0, -2.7);
      box(grid, 0.1, 0.012, 1.4, 0xe6dfca, -1.4, 0, -2.05);
      box(grid, 0.1, 0.012, 1.4, 0xe6dfca, 1.4, 0, -2.05);
      this.scene.add(grid);
    }
    for (let x = 0; x < 18; x++)
      for (let z = 0; z < 3; z++) {
        const p = at((z - 1) * 0.6, (x - 8.5) * 0.9);
        const tile = box(
          this.scene,
          0.9,
          0.012,
          0.6,
          (x + z) % 2 ? 0xeae9de : 0x20282a,
          p.x,
          0.045,
          p.z,
        );
        tile.rotation.y = p.heading;
      }
    // Covered main grandstand opposite the garages.
    const stand = new T.Group();
    const sp = at(45, -43);
    stand.position.set(sp.x, 0, sp.z);
    stand.rotation.y = sp.heading;
    this.scene.add(stand);
    for (let row = 0; row < 7; row++) {
      box(stand, 2.3, 0.65, 120, 0xa4a99a, -row * 1.7, 1 + row * 0.72, 0);
      for (let col = 0; col < 48; col++) {
        box(
          stand,
          0.7,
          0.5,
          1.3,
          (col + row) % 5 === 0
            ? 0xe2d9ba
            : (col + row) % 3 === 0
              ? 0xbd533c
              : 0x315c51,
          -row * 1.7,
          1.6 + row * 0.72,
          -58 + col * 2.4,
        );
      }
    }
    box(stand, 18, 0.3, 128, 0xedeade, -5.5, 10, 0);
    for (let i = 0; i < 6; i++)
      box(stand, 0.35, 9, 0.35, 0x40594f, -12, 4.5, -55 + i * 22);
  }
  landscape() {
    let seed = 41;
    const rand = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const positions: T.Vector3[] = [];
    for (let i = 0; i < 700 && positions.length < 140; i++) {
      const x = (rand() - 0.5) * 1450,
        z = (rand() - 0.5) * 1350;
      if (nearest(x, z).separation > 58 && Math.abs(x + 300) > 65)
        positions.push(new T.Vector3(x, 0, z));
    }
    const trunks = new T.InstancedMesh(
      new T.CylinderGeometry(0.3, 0.5, 4, 5),
      mat(0x6b6850),
      positions.length,
    );
    const crowns = new T.InstancedMesh(
      new T.IcosahedronGeometry(1, 1),
      mat(0x42644b),
      positions.length,
    );
    positions.forEach((p, i) => {
      const scale = 3 + rand() * 4;
      dummy.position.copy(p).add(new T.Vector3(0, 2, 0));
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.copy(p).add(new T.Vector3(0, 5 + scale * 0.4, 0));
      dummy.scale.set(scale, scale * 1.25, scale);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    });
    this.scene.add(trunks, crowns);
    // Low distant terrain keeps the circuit grounded without heavy external assets.
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const hill = new T.Mesh(
        new T.SphereGeometry(1, 16, 8),
        mat(i % 2 ? 0x7d9276 : 0x8da088),
      );
      hill.position.set(Math.cos(angle) * 1400, -30, Math.sin(angle) * 1400);
      hill.scale.set(220 + rand() * 180, 100 + rand() * 90, 220 + rand() * 180);
      this.scene.add(hill);
    }
    const clouds = new T.InstancedMesh(
      new T.SphereGeometry(1, 12, 8),
      new T.MeshBasicMaterial({ color: 0xf2f2e6, fog: true }),
      32,
    );
    for (let i = 0; i < 32; i++) {
      dummy.position.set(
        (rand() - 0.5) * 3000,
        210 + rand() * 160,
        (rand() - 0.5) * 3000,
      );
      dummy.scale.set(45 + rand() * 65, 5 + rand() * 8, 15 + rand() * 30);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.updateMatrix();
      clouds.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(clouds);
  }
  signage() {
    const p = at(12);
    const gantry = new T.Group();
    gantry.position.set(p.x, 0, p.z);
    gantry.rotation.y = p.heading;
    for (const side of [-1, 1])
      box(gantry, 0.6, 8, 0.65, 0x314c43, side * 11, 4, 0);
    box(gantry, 23, 2, 0.75, 0x19382f, 0, 7, 0);
    for (const side of [-1, 1]) {
      const face = new T.Mesh(
        new T.PlaneGeometry(22, 1.8),
        new T.MeshBasicMaterial({
          map: label("APEX  /  FORMULA", "#f3eee1", "#19382f", 128, 22 / 1.8),
        }),
      );
      face.position.set(0, 7, side * 0.39);
      if (side < 0) face.rotation.y = Math.PI;
      gantry.add(face);
    }
    for (let i = -2; i <= 2; i++) {
      const light = new T.Mesh(
        new T.CylinderGeometry(0.17, 0.17, 0.13, 12),
        mat(0xa32920),
      );
      light.rotation.x = Math.PI / 2;
      light.position.set(i * 0.6, 5.55, -0.4);
      gantry.add(light);
    }
    this.scene.add(gantry);
    const branding = new T.MeshBasicMaterial({
      map: label("SOLIS  MOTORSPORT", "#f7f1e2", "#d8432a", 128, 16 / 2.3),
    });
    for (const d of [320, 720, 1080, 1480, 1890]) {
      const p = at(d, WALL + 1);
      const sign = new T.Mesh(new T.PlaneGeometry(16, 2.3), branding);
      sign.position.set(p.x, 2.2, p.z);
      sign.rotation.y = p.heading - Math.PI / 2;
      this.scene.add(sign);
    }
    // Braking-distance boards are real course cues, placed before the main bends.
    for (const corner of [420, 700, 1010, 1310, 1630, 1930])
      for (const distance of [50, 100, 150]) {
        const p = at(corner - distance, -HALF_WIDTH - 2.3);
        const sign = new T.Mesh(
          new T.PlaneGeometry(1.35, 1.7),
          new T.MeshBasicMaterial({
            map: label(String(distance), "#172c28", "#f4f0df", 128, 1.35 / 1.7),
            side: T.DoubleSide,
          }),
        );
        sign.position.set(p.x, 1.2, p.z);
        sign.rotation.y = p.heading + Math.PI;
        this.scene.add(sign);
      }
  }
  syncCars(sim: Simulation) {
    while (this.cars.length < sim.drivers.length) {
      const i = this.cars.length;
      const car = makeCar(sim.drivers[i].color, i);
      this.scene.add(car);
      this.cars.push(car);
      const shadow = new T.Mesh(
        new T.PlaneGeometry(3.6, 6.1),
        new T.MeshBasicMaterial({
          color: 0x14231b,
          transparent: true,
          opacity: 0.12,
          depthWrite: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.05;
      this.carShadow.add(shadow);
    }
    this.cars.forEach((car, i) => {
      const d = sim.drivers[i];
      car.visible = !!d && (sim.phase !== "menu" || i === 0);
      this.carShadow.children[i].visible = car.visible;
      if (!d) return;
      car.position.set(d.x, 0, d.z);
      car.rotation.y = d.heading;
      car.rotation.z = this.reducedMotion
        ? 0
        : -d.steer * 0.008 * Math.min(d.speed / 30, 1.5);
      (car.userData.helmet as T.Mesh).visible = !(
        i === 0 &&
        this.cockpit &&
        sim.phase !== "menu"
      );
      const wheels = car.userData.wheels as T.Group[];
      wheels[0].rotation.y = wheels[1].rotation.y = d.steer * 0.32;
      const shadow = this.carShadow.children[i];
      shadow.position.set(d.x, 0.05, d.z);
      shadow.rotation.z = -d.heading;
    });
  }
  update(sim: Simulation, dt: number, elapsed: number) {
    this.syncCars(sim);
    const p = sim.player;
    const forward = new T.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    const right = new T.Vector3(Math.cos(p.heading), 0, -Math.sin(p.heading));
    const target = new T.Vector3(p.x, 0, p.z);
    let position: T.Vector3;
    if (sim.phase === "menu") {
      const orbit = this.reducedMotion ? 0 : Math.sin(elapsed * 0.08) * 0.1;
      position = target
        .clone()
        .addScaledVector(forward, 9 + orbit)
        .addScaledVector(right, 8.5);
      position.y = 4.6;
      target.addScaledVector(right, -3.3).addScaledVector(forward, 0.4);
      target.y = 0.4;
      this.camera.fov = 42;
    } else if (this.cockpit) {
      position = target.clone().addScaledVector(forward, -0.4);
      position.y = 1.32;
      target.addScaledVector(forward, 35);
      target.y = 1.2;
      this.camera.fov = 75 + p.speed * 0.08;
    } else {
      position = target
        .clone()
        .addScaledVector(forward, -10.8 - p.speed * 0.018);
      position.y = 4.8;
      target.addScaledVector(forward, 10 + p.speed * 0.12);
      target.y = 0.9;
      this.camera.fov = 52 + (this.reducedMotion ? 0 : p.speed * 0.12);
    }
    if (!this.reducedMotion && sim.phase === "racing")
      position.y += (Math.sin(elapsed * 29) * 0.012 * p.speed) / 90;
    if (!this.cameraReady) {
      this.camera.position.copy(position);
      this.cameraTarget.copy(target);
      this.cameraReady = true;
    } else {
      const smooth =
        sim.phase === "menu"
          ? 1 - Math.exp(-dt * 3)
          : this.cockpit
            ? 1
            : 1 - Math.exp(-dt * 8);
      this.camera.position.lerp(position, smooth);
      this.cameraTarget.lerp(target, smooth);
    }
    this.camera.lookAt(this.cameraTarget);
    this.camera.updateProjectionMatrix();
    this.sun.position.set(p.x - 75, 150, p.z + 100);
    this.sun.target.position.set(p.x, 0, p.z);
    this.renderer.render(this.scene, this.camera);
  }
  snapCamera() {
    this.cameraReady = false;
  }
  setQuality(quality: string) {
    this.quality = quality;
    this.renderer.shadowMap.enabled = quality === "high";
    this.resize();
  }
  resize() {
    const w = innerWidth,
      h = innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, this.quality === "high" ? 1.5 : 1),
    );
    this.renderer.setSize(w, h);
  }
}
