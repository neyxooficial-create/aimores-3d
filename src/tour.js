// Tour pela cidade: a câmera percorre, sem cortes, uma rota única que passa por todas as ruas do
// mapa (calculada no pipeline, city.tour). Curvas suavizadas, desacelera nas curvas fechadas e
// nos retornos, segue o relevo e os viadutos. Velocidade 1x–16x, pausa, visão na rua ou de drone,
// arrastar o mouse para olhar em volta, barra de progresso (clicar = ir para aquele ponto),
// continua de onde parou.
import * as THREE from 'three';

const BASE = 6;           // m/s at 1x (a brisk walk / slow bike)
const SPEEDS = [1, 2, 4, 8, 16];
const EYE = 1.7;

export class Tour {
  constructor({ city, camera, controls, groundAt, streets, day, dom, T }) {
    Object.assign(this, { camera, controls, groundAt, streets, day, dom, T });
    const t = city.tour || [];
    const n = t.length / 2;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.s = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.x[i] = t[i * 2]; this.z[i] = t[i * 2 + 1]; if (i) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]); }
    this.total = n ? this.s[n - 1] : 0;
    this.on = false; this.paused = false;
    this.pos = +(localStorage.getItem('aimores3d_tour') || 0) || 0;
    this.speedIdx = Math.max(0, SPEEDS.indexOf(+(localStorage.getItem('aimores3d_tourspd') || 2)));
    if (this.speedIdx < 0) this.speedIdx = 1;
    this.view = 0; // 0 street, 1 drone
    this.v = 0; this.yaw = 0; this.pitch = -0.04; this.lookYaw = 0; this.lookPitch = 0; this.y = null;
    this._i = 0;
    this._bind();
  }

  /** point on the route at arc length s (cached segment search) */
  at(s, out) {
    const n = this.x.length;
    s = Math.max(0, Math.min(this.total, s));
    let i = this._i;
    while (i < n - 2 && this.s[i + 1] < s) i++;
    while (i > 0 && this.s[i] > s) i--;
    this._i = i;
    const L = this.s[i + 1] - this.s[i] || 1, t = (s - this.s[i]) / L;
    out[0] = this.x[i] + (this.x[i + 1] - this.x[i]) * t; out[1] = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    return out;
  }
  /** smoothed point: average of samples over ±w metres (rounds every corner) */
  smooth(s, w, out) {
    const tmp = this._tmp || (this._tmp = [0, 0]);
    let x = 0, z = 0; const K = 6;
    const i0 = this._i;
    for (let k = -K; k <= K; k++) { this.at(s + k * w / K, tmp); x += tmp[0]; z += tmp[1]; }
    this._i = i0;
    out[0] = x / (2 * K + 1); out[1] = z / (2 * K + 1);
    return out;
  }

  start() {
    if (!this.total) return;
    if (this.onStart) this.onStart();
    this.on = true; this.paused = false;
    this.controls.enabled = false;
    if (this.pos >= this.total - 5) this.pos = 0;
    this.y = null; this.v = 0;
    const a = this.smooth(this.pos, 6, [0, 0]), b = this.smooth(this.pos + 15, 6, [0, 0]);
    this.yaw = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    this.dom.hud.classList.add('show');
    document.body.classList.add('touring');
    this._ui(true);
  }
  stop() {
    if (!this.on) return;
    this.on = false;
    localStorage.setItem('aimores3d_tour', String(Math.floor(this.pos)));
    this.controls.enabled = true;
    const p = this.camera.position, dir = new THREE.Vector3(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.controls.target.set(p.x + dir.x * 30, this.T.at(p.x + dir.x * 30, p.z + dir.z * 30), p.z + dir.z * 30);
    this.camera.position.set(p.x - dir.x * 40, p.y + 35, p.z - dir.z * 40);
    this.controls.update();
    this.dom.hud.classList.remove('show');
    document.body.classList.remove('touring');
    if (this.onStop) this.onStop();
  }

  _bind() {
    const d = this.dom;
    d.play.onclick = () => { this.paused = !this.paused; this._ui(true); };
    d.speed.onclick = () => { this.speedIdx = (this.speedIdx + 1) % SPEEDS.length; localStorage.setItem('aimores3d_tourspd', SPEEDS[this.speedIdx]); this._ui(true); };
    d.cam.onclick = () => { this.view = (this.view + 1) % 2; this._ui(true); };
    d.exit.onclick = () => this.stop();
    d.bar.addEventListener('pointerdown', e => {
      const r = d.bar.getBoundingClientRect();
      this.pos = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * this.total;
      this._i = 0; this.y = null; this.v = 0;
      const a = this.smooth(this.pos, 6, [0, 0]), b = this.smooth(this.pos + 15, 6, [0, 0]);
      this.yaw = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    });
    addEventListener('keydown', e => {
      if (!this.on) return;
      if (e.code === 'Space') { this.paused = !this.paused; this._ui(true); e.preventDefault(); }
      if (e.code === 'Equal' || e.code === 'NumpadAdd') { this.speedIdx = Math.min(SPEEDS.length - 1, this.speedIdx + 1); this._ui(true); }
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') { this.speedIdx = Math.max(0, this.speedIdx - 1); this._ui(true); }
      if (e.code === 'KeyC') { this.view = (this.view + 1) % 2; this._ui(true); }
      if (e.code === 'Escape') this.stop();
    });
    // drag to look around; it eases back to the road direction when released
    const el = document.getElementById('app');
    let id = null, lx = 0, ly = 0;
    el.addEventListener('pointerdown', e => { if (!this.on) return; id = e.pointerId; lx = e.clientX; ly = e.clientY; });
    addEventListener('pointermove', e => {
      if (!this.on || e.pointerId !== id) return;
      this.lookYaw = Math.max(-2.8, Math.min(2.8, this.lookYaw + (e.clientX - lx) * 0.005));
      this.lookPitch = Math.max(-0.9, Math.min(0.8, this.lookPitch - (e.clientY - ly) * 0.004));
      lx = e.clientX; ly = e.clientY;
    });
    addEventListener('pointerup', e => { if (e.pointerId === id) id = null; });
    this._dragging = () => id !== null;
  }

  update(dt) {
    if (!this.on) return;
    const sp = BASE * SPEEDS[this.speedIdx];
    // slow down before sharp turns and dead-end U-turns: heading now vs 12 m / 25 m ahead
    const P = this._p || (this._p = [[0, 0], [0, 0], [0, 0], [0, 0]]);
    this.smooth(this.pos, 5, P[0]); this.smooth(this.pos + 12, 5, P[1]); this.smooth(this.pos + 26, 5, P[2]);
    const h0 = Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]), h1 = Math.atan2(P[2][1] - P[1][1], P[2][0] - P[1][0]);
    const turn = Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
    const k = Math.max(0.22, 1 - turn / Math.PI * 1.5);
    const target = this.paused ? 0 : sp * k;
    this.v += (target - this.v) * Math.min(1, dt * (target < this.v ? 3 : 1.2));
    this.pos += this.v * dt;
    if (this.pos >= this.total) { this.pos = this.total; this.paused = true; this._ui(true); }
    // position (corners rounded over ±7 m), heading looks ~14 m ahead
    const c = this.smooth(this.pos, 7, P[3]);
    const a = this.smooth(this.pos + 14, 9, P[0]);
    const yawT = Math.atan2(a[0] - c[0], -(a[1] - c[1]));
    let dy = Math.atan2(Math.sin(yawT - this.yaw), Math.cos(yawT - this.yaw));
    const maxRate = 1.6; // rad/s
    this.yaw += Math.max(-maxRate * dt, Math.min(maxRate * dt, dy * Math.min(1, dt * 4)));
    if (!this._dragging()) { this.lookYaw *= Math.max(0, 1 - dt * 0.8); this.lookPitch *= Math.max(0, 1 - dt * 0.8); }
    // height: ground (viaduct decks included, using the current height as reference)
    const g = this.groundAt(c[0], c[1], this.y === null ? this.T.at(c[0], c[1]) + 1 : this.y);
    this.y = this.y === null ? g : this.y + (g - this.y) * Math.min(1, dt * Math.max(6, this.v * 0.8));
    this.y = Math.max(this.y, this.T.at(c[0], c[1]) + 0.05); // never below the ground, even at 16x
    const yaw = this.yaw + this.lookYaw;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    if (this.view === 0) {
      this.camera.position.set(c[0], this.y + EYE, c[1]);
      this.camera.rotation.set(this.pitch + this.lookPitch, -yaw, 0, 'YXZ');
      this.controls.target.set(c[0] + fx * 20, this.y + EYE, c[1] + fz * 20);
    } else {
      // drone: 22 m up, 28 m behind, looking at a point ahead
      const bx = c[0] - fx * 28, bz = c[1] - fz * 28;
      const gy = Math.max(this.y, this.T.inside(bx, bz) ? this.T.at(bx, bz) : this.y);
      this.camera.position.set(bx, gy + 22, bz);
      this.camera.lookAt(c[0] + fx * 10, this.y + 2 + this.lookPitch * 20, c[1] + fz * 10);
      this.controls.target.set(c[0], this.y, c[1]);
    }
    this._ui();
  }

  _ui(force) {
    const now = performance.now();
    if (!force && now - (this._t || 0) < 250) return;
    this._t = now;
    const d = this.dom;
    d.play.textContent = this.paused ? '▶' : '⏸';
    d.speed.textContent = '⏩ ' + SPEEDS[this.speedIdx] + 'x';
    d.cam.textContent = this.view ? '🚁 Drone' : '🚶 Na rua';
    const f = this.total ? this.pos / this.total : 0;
    d.fill.style.width = (f * 100).toFixed(2) + '%';
    const left = (this.total - this.pos) / (BASE * SPEEDS[this.speedIdx]);
    const mm = Math.round(left / 60);
    d.info.textContent = `${Math.round(f * 100)}% · ${(this.pos / 1000).toFixed(1)} de ${(this.total / 1000).toFixed(1)} km · ~${mm >= 60 ? Math.floor(mm / 60) + ' h ' + (mm % 60) + ' min' : mm + ' min'}`;
    const c = this._p ? this._p[3] : [0, 0];
    d.street.textContent = (this.streets && this.streets.nameAt(c[0], c[1])) || '—';
    if (now - (this._saveT || 0) > 3000) { this._saveT = now; localStorage.setItem('aimores3d_tour', String(Math.floor(this.pos))); }
  }
}
