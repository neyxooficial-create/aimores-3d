// Vida na cidade: cachorros vira-lata andando e parando nas ruas perto da câmera, e revoadas de
// pássaros no começo da manhã e no fim da tarde. Tudo instanciado e só perto de onde se olha.
import * as THREE from 'three';
import { GeoBuilder, rng, srgb } from './util.js';

// ------------------------------------------------------------------ dogs
function dogGeo() {
  // body parts; attribute "leg": 0 body, 1..4 legs (front-left, front-right, back-left, back-right), 5 tail
  const g = new GeoBuilder(true, false).enableExtra();
  const box = (x0, x1, y0, y1, z0, z1, part, col = [1, 1, 1]) => {
    const P = (x, y, z) => [x, y, z];
    const f = (a, b, c, d) => g.quad(a, b, c, d, null, null, null, null, col, null, null, part);
    f(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)); f(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1));
    f(P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), P(x0, y0, z0)); f(P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0));
    f(P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), P(x0, y0, z1)); f(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1));
  };
  box(-0.3, 0.28, 0.32, 0.56, -0.12, 0.12, 0);                 // body
  box(0.24, 0.46, 0.46, 0.66, -0.09, 0.09, 0);                 // head
  box(0.44, 0.56, 0.48, 0.58, -0.05, 0.05, 0, [0.75, 0.75, 0.75]); // snout
  box(0.27, 0.33, 0.64, 0.74, 0.04, 0.09, 0); box(0.27, 0.33, 0.64, 0.74, -0.09, -0.04, 0); // ears
  box(0.56, 0.58, 0.52, 0.56, -0.025, 0.025, 0, [0.05, 0.05, 0.05]); // nose
  const legs = [[0.2, 0.08, 1], [0.2, -0.08, 2], [-0.22, 0.08, 3], [-0.22, -0.08, 4]];
  for (const [x, z, k] of legs) box(x - 0.035, x + 0.035, 0, 0.36, z - 0.035, z + 0.035, k);
  box(-0.44, -0.29, 0.5, 0.56, -0.025, 0.025, 5);              // tail
  const geo = g.geometry();
  geo.setAttribute('leg', geo.getAttribute('extra')); geo.deleteAttribute('extra');
  return geo;
}
function dogMaterial(time) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float leg;\nattribute vec2 iDog;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float mv = iDog.x, ph = iDog.y;
    if (leg > 0.5 && leg < 4.5) {
      float side = (leg < 2.5) ? 1.0 : -1.0;
      float opp = (mod(leg, 2.0) > 0.5) ? 1.0 : -1.0;
      float sw = sin(uTime * 11.0 + ph) * 0.45 * mv * side * opp;
      float hip = 0.36;
      float yy = transformed.y - hip;
      transformed.x += yy * sin(sw);
      transformed.y = hip + yy * cos(sw);
    }
    if (leg > 4.5) transformed.z += sin(uTime * 14.0 + ph) * 0.08 * (transformed.x + 0.29) * -6.0;
    transformed.y += abs(sin(uTime * 11.0 + ph)) * 0.025 * mv;
  }`);
  };
  m.customProgramCacheKey = () => 'dog';
  return m;
}
const COATS = [[176, 120, 70], [196, 150, 96], [40, 34, 30], [230, 222, 205], [120, 84, 56], [150, 150, 150]];

// ------------------------------------------------------------------ birds
function birdGeo() {
  const g = new GeoBuilder(true, false).enableExtra();
  const c = [0.12, 0.12, 0.14];
  // body
  g.tri([0.18, 0, 0], [-0.16, 0.02, 0.03], [-0.16, 0.02, -0.03], null, null, null, c, null, null, 0);
  g.tri([0.18, 0, 0], [-0.16, 0.02, -0.03], [-0.16, -0.02, 0], null, null, null, c, null, null, 0);
  // wings (extra = 1 on the tips: they flap)
  for (const s of [1, -1]) {
    g.tri([0.08, 0, 0], [-0.06, 0, 0], [-0.02, 0, 0.42 * s], null, null, null, c, null, null, 0);
    g.tri([-0.02, 0, 0.42 * s], [-0.06, 0, 0], [-0.12, 0, 0.42 * s], null, null, null, c, null, null, 1);
  }
  const geo = g.geometry();
  geo.setAttribute('tip', geo.getAttribute('extra')); geo.deleteAttribute('extra');
  return geo;
}
function birdMaterial(time) {
  const m = new THREE.MeshBasicMaterial({ color: 0x1c1c20, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tip;\nattribute float iPh;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  float fl = sin(uTime * 9.0 + iPh);
  transformed.y += fl * abs(transformed.z) * 0.9;`);
  };
  m.customProgramCacheKey = () => 'bird';
  return m;
}

export class Life {
  constructor({ city, T, scene, day, Q }) {
    this.T = T; this.day = day;
    this.group = new THREE.Group(); this.group.name = 'vida';
    scene.add(this.group);
    const R = this.R = rng(2468);
    // street segments where dogs may walk (residential / paved streets, not the highway)
    this.segs = [];
    for (const r of city.roads) {
      if (!['residential', 'unclassified', 'tertiary', 'living_street'].includes(r.hw) || r.b || r.ring) continue;
      for (let i = 0; i < r.p.length - 1; i++) {
        const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], L = Math.hypot(bx - ax, bz - az);
        if (L > 8) this.segs.push({ ax, az, bx, bz, L, w: r.w || 6 });
      }
    }
    this.sg = new Map();
    this.segs.forEach((s, i) => { const k = Math.floor((s.ax + s.bx) / 2 / 60) + ',' + Math.floor((s.az + s.bz) / 2 / 60); if (!this.sg.has(k)) this.sg.set(k, []); this.sg.get(k).push(s); });
    // ---- dogs
    const nD = { low: 0, medium: 10, high: 16, ultra: 24 }[Q] || 0;
    this.dogs = [];
    if (nD) {
      const geo = dogGeo();
      this.dogAttr = new THREE.InstancedBufferAttribute(new Float32Array(nD * 2), 2);
      geo.setAttribute('iDog', this.dogAttr);
      this.dogMesh = new THREE.InstancedMesh(geo, dogMaterial(day.uniforms.uTime), nD);
      this.dogMesh.frustumCulled = false; this.dogMesh.castShadow = false; this.dogMesh.receiveShadow = true;
      this.dogMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const c = new THREE.Color();
      for (let i = 0; i < nD; i++) {
        const coat = COATS[Math.floor(R() * COATS.length)];
        c.setRGB(...srgb(...coat)); this.dogMesh.setColorAt(i, c);
        this.dogs.push({ seg: null, t: 0, dir: 1, side: 1, v: 0, wait: R() * 4, ph: R() * 6.28, scale: 0.85 + R() * 0.4 });
      }
      this.group.add(this.dogMesh);
    }
    // ---- birds
    const nB = { low: 0, medium: 18, high: 28, ultra: 40 }[Q] || 0;
    this.birds = [];
    if (nB) {
      const geo = birdGeo();
      const ph = new Float32Array(nB);
      for (let i = 0; i < nB; i++) { ph[i] = R() * 6.28; this.birds.push({ r: 8 + R() * 22, h: R() * 10, sp: 0.35 + R() * 0.25, a: R() * 6.28, off: [(R() - 0.5) * 10, (R() - 0.5) * 10] }); }
      geo.setAttribute('iPh', new THREE.InstancedBufferAttribute(ph, 1));
      this.birdMesh = new THREE.InstancedMesh(geo, birdMaterial(day.uniforms.uTime), nB);
      this.birdMesh.frustumCulled = false;
      this.birdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(this.birdMesh);
      // the flock wanders between the praça, the igreja and the river
      const poi = n => { const p = (city.extras.poi || []).find(q => q[0].startsWith(n)); return p ? [p[1], p[2]] : [0, 0]; };
      this.route = [poi('Praça'), poi('Igreja'), [-700, -880], [-300, -600], poi('Estação')];
    }
    this.M = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0);
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.time = 0;
  }

  _pickSeg(x, z) {
    const out = [];
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const a = this.sg.get((Math.floor(x / 60) + dx) + ',' + (Math.floor(z / 60) + dz)); if (a) out.push(...a); }
    return out.length ? out[Math.floor(this.R() * out.length)] : null;
  }

  update(dt, hours, camera) {
    if (!this.group.visible) return;
    this.time += dt;
    const { M, q, v, s, up, zero } = this;
    const cx = camera.position.x, cz = camera.position.z;
    const high = camera.position.y - this.T.at(cx, cz) > 90;
    // ---- dogs: only around the camera at street level; respawn when left behind
    if (this.dogMesh) {
      const day = hours > 5.5 && hours < 22;
      for (let i = 0; i < this.dogs.length; i++) {
        const d = this.dogs[i];
        if (high || !day) { this.dogMesh.setMatrixAt(i, zero); continue; }
        if (!d.seg || Math.hypot(d.x - cx, d.z - cz) > 170) {
          d.seg = this._pickSeg(cx, cz); if (!d.seg) { this.dogMesh.setMatrixAt(i, zero); continue; }
          d.t = this.R() * d.seg.L; d.dir = this.R() < 0.5 ? 1 : -1; d.side = this.R() < 0.5 ? 1 : -1; d.wait = this.R() * 3;
        }
        const sg = d.seg;
        if (d.wait > 0) { d.wait -= dt; d.v = 0; }
        else {
          d.v = 1.4 + (i % 3) * 0.4;
          d.t += d.dir * d.v * dt;
          if (d.t < 0 || d.t > sg.L || this.R() < dt * 0.05) { d.dir = -d.dir; d.t = Math.max(0, Math.min(sg.L, d.t)); d.wait = 1 + this.R() * 6; }
        }
        const ux = (sg.bx - sg.ax) / sg.L, uz = (sg.bz - sg.az) / sg.L;
        const off = d.side * (sg.w / 2 + 0.6);
        d.x = sg.ax + ux * d.t - uz * off; d.z = sg.az + uz * d.t + ux * off;
        q.setFromAxisAngle(up, Math.atan2(-uz * d.dir, ux * d.dir));
        v.set(d.x, this.T.at(d.x, d.z) + 0.16, d.z); s.setScalar(d.scale);
        M.compose(v, q, s); this.dogMesh.setMatrixAt(i, M);
        this.dogAttr.array[i * 2] = d.v > 0 ? 1 : 0; this.dogAttr.array[i * 2 + 1] = d.ph;
      }
      this.dogMesh.instanceMatrix.needsUpdate = true; this.dogAttr.needsUpdate = true;
    }
    // ---- birds: dawn and dusk
    if (this.birdMesh) {
      const act = (hours > 5.3 && hours < 8) || (hours > 16.3 && hours < 18.9);
      if (!act) { this.birdMesh.count = 0; return; }
      this.birdMesh.count = this.birds.length;
      const rt = this.route, L = rt.length, u = (this.time * 0.006) % L, k = Math.floor(u), f = u - k;
      const a = rt[k], b = rt[(k + 1) % L], sm = f * f * (3 - 2 * f);
      const fx = a[0] + (b[0] - a[0]) * sm, fz = a[1] + (b[1] - a[1]) * sm;
      const gy = this.T.inside(fx, fz) ? this.T.at(fx, fz) : 80;
      for (let i = 0; i < this.birds.length; i++) {
        const bd = this.birds[i];
        bd.a += bd.sp * dt;
        const x = fx + bd.off[0] + Math.cos(bd.a) * bd.r, z = fz + bd.off[1] + Math.sin(bd.a) * bd.r;
        const y = gy + 35 + bd.h + Math.sin(bd.a * 2 + i) * 2;
        q.setFromAxisAngle(up, Math.atan2(-Math.cos(bd.a), -Math.sin(bd.a)));
        v.set(x, y, z); s.setScalar(1.4);
        M.compose(v, q, s); this.birdMesh.setMatrixAt(i, M);
      }
      this.birdMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
