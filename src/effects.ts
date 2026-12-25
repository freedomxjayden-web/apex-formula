import * as T from "three";
import type { Driver, Simulation } from "./simulation.ts";
import { HALF_WIDTH } from "./track.ts";

const CAPACITY = 640,
  MARKS = 320;
interface Particle {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  kind: number;
}
const transform = new T.Object3D();

/** Bounded particle and tyre-mark pools: no per-frame meshes or GPU allocations. */
export class RaceEffects {
  private particles: Particle[] = Array.from({ length: CAPACITY }, () => ({
    life: 0,
    maxLife: 1,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0,
    kind: 0,
  }));
  private cursor = 0;
  private geometry = new T.BufferGeometry();
  readonly points: T.Points;
  readonly marks: T.InstancedMesh;
  private markLife = new Float32Array(MARKS);
  private markPositions = Array.from({ length: MARKS }, () => ({
    x: 0,
    z: 0,
    h: 0,
    length: 0,
  }));
  private markCursor = 0;
  private markTimer = 0;
  private emissions = new Float32Array(8);
  private lastImpacts = new Int32Array(8);
  private lastRecovery = new Int32Array(8);
  private previousPlayer: Driver | null = null;
  private previousTime = 0;
  private seed = 7919;
  private lastCrashes = new Int32Array(8);
  private bursts: {
    root: T.Group;
    fire: T.Mesh;
    light: T.PointLight;
    age: number;
    active: boolean;
    parts: { mesh: T.Mesh; velocity: T.Vector3 }[];
  }[] = [];
  quality = "high";
  stats = { smoke: 0, dust: 0, sparks: 0, marks: 0, active: 0 };
  constructor(scene: T.Scene) {
    this.geometry.setAttribute(
      "position",
      new T.BufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(
        T.DynamicDrawUsage,
      ),
    );
    this.geometry.setAttribute(
      "tint",
      new T.BufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(
        T.DynamicDrawUsage,
      ),
    );
    for (const attr of ["size", "alpha"])
      this.geometry.setAttribute(
        attr,
        new T.BufferAttribute(new Float32Array(CAPACITY), 1).setUsage(
          T.DynamicDrawUsage,
        ),
      );
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { pixelScale: { value: 400 } },
      vertexShader: `attribute vec3 tint;attribute float size;attribute float alpha;varying vec3 vTint;varying float vAlpha;uniform float pixelScale;
        void main(){vTint=tint;vAlpha=alpha;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(size*pixelScale/max(1.,-p.z),1.,90.);}`,
      fragmentShader:
        `varying vec3 vTint;varying float vAlpha;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.||vAlpha<.001)discard;float a=pow(1.-r*r,2.)*vAlpha;gl_FragColor=vec4(vTint,a);#include <tonemapping_fragment>
        #include <colorspace_fragment>}`.replace(";#include", ";\n#include"),
    });
    this.points = new T.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
    this.marks = new T.InstancedMesh(
      new T.PlaneGeometry(1, 1),
      new T.MeshBasicMaterial({
        color: 0x202321,
        transparent: true,
        opacity: 0.27,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      MARKS,
    );
    this.marks.frustumCulled = false;
    this.marks.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(this.marks);
    const geo = new T.IcosahedronGeometry(1, 1),
      fragment = new T.BoxGeometry(0.18, 0.035, 0.35);
    for (let i = 0; i < 8; i++) {
      const root = new T.Group(),
        fire = new T.Mesh(
          geo,
          new T.MeshBasicMaterial({
            color: 0xff981e,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
          }),
        ),
        light = new T.PointLight(0xff631a, 0, 18);
      root.add(fire, light);
      const parts = Array.from({ length: 8 }, () => {
        const mesh = new T.Mesh(
          fragment,
          new T.MeshStandardMaterial({ color: 0x24282a, roughness: 0.6 }),
        );
        root.add(mesh);
        return { mesh, velocity: new T.Vector3() };
      });
      root.visible = false;
      scene.add(root);
      this.bursts.push({ root, fire, light, age: 0, active: false, parts });
    }
    this.reset();
  }
  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  reset() {
    this.lastCrashes.fill(0);
    for (const b of this.bursts) {
      b.root.visible = false;
      b.active = false;
    }
    for (const p of this.particles) p.life = 0;
    this.markLife.fill(0);
    this.emissions.fill(0);
    this.lastImpacts.fill(0);
    this.lastRecovery.fill(0);
    this.cursor = 0;
    this.markCursor = 0;
    this.markTimer = 0;
    this.stats = { smoke: 0, dust: 0, sparks: 0, marks: 0, active: 0 };
    for (let i = 0; i < MARKS; i++) {
      transform.position.set(0, -10, 0);
      transform.scale.set(0, 0, 0);
      transform.updateMatrix();
      this.marks.setMatrixAt(i, transform.matrix);
    }
    this.marks.instanceMatrix.needsUpdate = true;
    this.upload();
  }
  private bike = false;
  private emit(d: Driver, kind: number, side: number = 0) {
    const p = this.particles[this.cursor++ % CAPACITY],
      r = this.random.bind(this);
    const wheelSide = side || (r() < 0.5 ? -1 : 1);
    p.x =
      d.x +
      Math.cos(d.heading) * wheelSide * (this.bike ? 0 : 0.87) -
      Math.sin(d.heading) * (this.bike ? 0.72 : 1.75);
    p.z =
      d.z -
      Math.sin(d.heading) * wheelSide * (this.bike ? 0 : 0.87) -
      Math.cos(d.heading) * (this.bike ? 0.72 : 1.75);
    p.y = kind === 2 ? 0.3 : 0.18;
    p.maxLife = kind === 2 ? 0.3 + r() * 0.4 : 0.7 + r() * 0.8;
    p.life = p.maxLife;
    p.kind = kind;
    p.vx =
      (r() - 0.5) * (kind === 2 ? 12 : 2) -
      Math.sin(d.heading) * d.speed * 0.05;
    p.vz =
      (r() - 0.5) * (kind === 2 ? 12 : 2) -
      Math.cos(d.heading) * d.speed * 0.05;
    p.vy = kind === 2 ? 1 + r() * 4 : 0.4 + r() * 0.6;
    p.size = kind === 2 ? 0.05 : 0.35 + r() * 0.25;
    if (kind === 0) this.stats.smoke++;
    else if (kind === 1) this.stats.dust++;
    else this.stats.sparks++;
  }
  private tyreMark(d: Driver, side: number, length: number) {
    const i = this.markCursor++ % MARKS;
    this.markLife[i] = 18;
    this.markPositions[i] = {
      x:
        d.x +
        Math.cos(d.heading) * side * (this.bike ? 0 : 0.87) -
        Math.sin(d.heading) * (this.bike ? 0.72 : 1.75),
      z:
        d.z -
        Math.sin(d.heading) * side * (this.bike ? 0 : 0.87) -
        Math.cos(d.heading) * (this.bike ? 0.72 : 1.75),
      h: d.heading,
      length,
    };
    this.stats.marks++;
  }
  update(sim: Simulation, frameDt: number, reduced: boolean) {
    this.bike = sim.vehicle === "motorcycle";
    if (this.previousPlayer !== sim.player || sim.time < this.previousTime) {
      this.reset();
      this.previousPlayer = sim.player;
      this.previousTime = sim.time;
    }
    const dt = Math.max(
      0,
      Math.min(frameDt, sim.time - this.previousTime, 0.1),
    );
    this.previousTime = sim.time;
    if (dt > 0) {
      for (const d of sim.drivers) {
        if (d.crashCount > this.lastCrashes[d.id]) {
          this.lastCrashes[d.id] = d.crashCount;
          if (!d.fire) continue;
          const b = this.bursts[d.id];
          b.active = true;
          b.age = 0;
          b.root.position.set(d.x, 0.4, d.z);
          b.root.visible = true;
          b.parts.forEach((part, i) => {
            part.mesh.position.set(0, 0, 0);
            part.mesh.visible = this.quality === "high" || i < 3;
            part.velocity.set(
              (this.random() - 0.5) * 10,
              2 + this.random() * 5,
              (this.random() - 0.5) * 10,
            );
          });
        }
        if (!d.crashed && this.bursts[d.id].active) {
          this.bursts[d.id].active = false;
          this.bursts[d.id].root.visible = false;
        }
      }
      for (const b of this.bursts) {
        if (!b.active) continue;
        b.age += dt;
        b.fire.visible = b.age < 0.85;
        b.fire.scale.setScalar(
          0.2 + Math.sin(Math.min(1, b.age / 0.85) * Math.PI) * 2.2,
        );
        (b.fire.material as T.MeshBasicMaterial).opacity = Math.max(
          0,
          0.95 - b.age,
        );
        b.light.intensity =
          reduced || this.quality !== "high"
            ? 0
            : Math.max(0, 14 * (1 - b.age / 0.5));
        for (const p of b.parts) {
          p.velocity.y -= 9.81 * dt;
          p.mesh.position.addScaledVector(p.velocity, dt);
          if (p.mesh.position.y < -0.32) {
            p.mesh.position.y = -0.32;
            p.velocity.multiplyScalar(0.6);
            p.velocity.y = Math.abs(p.velocity.y) * 0.25;
          }
          p.mesh.rotation.x += dt * 4;
          p.mesh.rotation.z += dt * 3;
        }
        if (b.age < 5 && this.random() < dt * 25) {
          const d = sim.drivers[this.bursts.indexOf(b)];
          if (d) {
            this.emit(d, 4);
            const p = this.particles[(this.cursor - 1 + CAPACITY) % CAPACITY];
            p.x = d.x + (this.random() - 0.5);
            p.z = d.z + (this.random() - 0.5);
            p.y = 0.7;
            p.maxLife = p.life = 2.5;
            p.size = 0.7;
            p.vy = 1.3;
          }
        }
        if (b.age > 7) {
          b.active = false;
          b.root.visible = false;
        }
      }
      this.markTimer += dt;
      const stamp = this.markTimer > 0.055;
      for (const d of sim.drivers) {
        if (d.finished) continue;
        if (
          this.bike &&
          d.crashed &&
          d.slideSpeed > 2 &&
          this.random() < dt * (this.quality === "high" ? 28 : 9)
        )
          this.emit(d, 2);
        if (this.lastRecovery[d.id] !== d.recovery) {
          this.lastRecovery[d.id] = d.recovery;
          this.emissions[d.id] = 0;
          continue;
        }
        const nearby = Math.hypot(d.x - sim.player.x, d.z - sim.player.z) < 100;
        const gravel = Math.abs(d.offset) > HALF_WIDTH + 0.6 && d.speed > 5;
        const skidding =
          Math.abs(d.offset) < HALF_WIDTH && d.skid > 0.3 && d.speed > 15;
        if (nearby && (gravel || skidding)) {
          this.emissions[d.id] +=
            dt * (this.quality === "high" ? 26 : 9) * (reduced ? 0.45 : 1);
          while (this.emissions[d.id] >= 1) {
            this.emit(d, gravel ? 1 : 0);
            this.emissions[d.id]--;
          }
          if (stamp && skidding) {
            this.tyreMark(d, -1, d.speed * 0.065);
            if (!this.bike) this.tyreMark(d, 1, d.speed * 0.065);
          }
        } else this.emissions[d.id] = 0;
        if (d.impacts > this.lastImpacts[d.id] && d.impactForce > 5 && nearby)
          for (let i = 0; i < (this.quality === "high" ? 14 : 5); i++)
            this.emit(d, 2, Math.sign(d.offset));
        this.lastImpacts[d.id] = d.impacts;
      }
      if (stamp) this.markTimer = 0;
      for (const p of this.particles) {
        if (p.life <= 0) continue;
        p.life = Math.max(0, p.life - dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.kind === 2) {
          p.vy -= 9.81 * dt;
          if (p.y < 0.04) p.life = 0;
        } else {
          p.size += dt * 0.9;
          p.vx *= 1 - dt * 0.7;
          p.vz *= 1 - dt * 0.7;
        }
      }
      for (let i = 0; i < MARKS; i++) {
        if (this.markLife[i] <= 0) continue;
        this.markLife[i] = Math.max(0, this.markLife[i] - dt);
        const p = this.markPositions[i];
        transform.position.set(p.x, 0.048, p.z);
        transform.rotation.set(-Math.PI / 2, 0, p.h);
        transform.scale.set(
          0.27 * Math.min(1, this.markLife[i] / 3),
          p.length,
          1,
        );
        transform.updateMatrix();
        this.marks.setMatrixAt(i, transform.matrix);
      }
      this.marks.instanceMatrix.needsUpdate = true;
    }
    this.upload();
  }
  private upload() {
    const position = this.geometry.attributes.position,
      tint = this.geometry.attributes.tint,
      size = this.geometry.attributes.size,
      alpha = this.geometry.attributes.alpha;
    let active = 0;
    for (let i = 0; i < CAPACITY; i++) {
      const p = this.particles[i];
      position.setXYZ(i, p.x, p.y, p.z);
      size.setX(i, p.size);
      alpha.setX(
        i,
        p.life <= 0
          ? 0
          : Math.sin((Math.PI * p.life) / p.maxLife) *
              (p.kind === 2 ? 0.95 : 0.33),
      );
      if (p.kind === 4) tint.setXYZ(i, 0.1, 0.11, 0.12);
      else if (p.kind === 0) tint.setXYZ(i, 0.72, 0.76, 0.78);
      else if (p.kind === 1) tint.setXYZ(i, 0.65, 0.52, 0.33);
      else tint.setXYZ(i, 3.5, 1.7, 0.25);
      if (p.life > 0) active++;
    }
    this.stats.active = active;
    for (const a of [position, tint, size, alpha]) a.needsUpdate = true;
    (this.points.material as T.ShaderMaterial).uniforms.pixelScale.value =
      innerHeight *
      (this.quality === "high" ? Math.min(devicePixelRatio, 1.5) : 1) *
      0.75;
  }
}
