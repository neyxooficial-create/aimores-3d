// Trânsito: procedural vehicles (hatch, sedan, SUV, pickup, moto, bus, truck), right-hand traffic
// on the street graph with simple car-following, parked cars, head/tail lights at night.
import * as THREE from 'three';
import { GeoBuilder, rng, hash, srgb, contactShadows } from './util.js';

// vertex attribute "part": 0 = fixed colour, 1 = body paint (instance colour), 2 = headlight, 3 = taillight, 4 = glass
const GLASS = srgb(78, 92, 108), TYRE = srgb(24, 24, 26), RIM = srgb(150, 152, 155), TRIM = srgb(40, 40, 42), CHROME = srgb(190, 190, 195);
const HEAD = srgb(245, 245, 230), TAIL = srgb(170, 20, 20), PLATE = srgb(230, 230, 225), SEAT = srgb(30, 30, 32);

class VB {
  constructor() { this.g = new GeoBuilder(true, false).enableExtra(); }
  quad(a, b, c, d, col, part = 0) { this.g.quad(a, b, c, d, null, null, null, null, col, null, null, part); }
  tri(a, b, c, col, part = 0) { this.g.tri(a, b, c, null, null, null, col, null, null, part); }
  /** triangle with per-vertex normals (smooth shading) */
  triN(a, b, c, na, nb, nc, col, part = 0) {
    const g = this.g; g._grow(3);
    g.vert(a, na, null, col, part); g.vert(b, nb, null, col, part); g.vert(c, nc, null, col, part);
  }
  quadN(a, b, c, d, na, nb, nc, nd, col, part = 0) { this.triN(a, b, c, na, nb, nc, col, part); this.triN(a, c, d, na, nc, nd, col, part); }
  /** axis-aligned box: x (forward) y (up) z (left) */
  box(x0, x1, y0, y1, z0, z1, col, part = 0, faces = 'all') {
    const P = (x, y, z) => [x, y, z];
    const f = faces === 'all' ? 'tbfkrl' : faces;
    if (f.includes('t')) this.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0), col, part);
    if (f.includes('b')) this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), col, part);
    if (f.includes('f')) this.quad(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), col, part);
    if (f.includes('k')) this.quad(P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), P(x0, y0, z0), col, part);
    if (f.includes('r')) this.quad(P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), col, part);
    if (f.includes('l')) this.quad(P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), P(x0, y0, z1), col, part);
  }
  /**
   * Lofted body. stations: [{ x, w (half width), y0 (sill), yb (belt / shoulder), yt (top at the
   * centre line), tw (half width of the top edge), glass: 'side' | 'top' | 'both' | null }]
   * Cross-section (left half, mirrored): sill -> lower side -> belt -> top edge -> crown.
   * Smooth normals around and along the body; glass where the station pair says so.
   */
  loft(st, paint = [1, 1, 1], endCaps = true) {
    const ring = s => {
      const crown = Math.min(0.05, (s.yt - s.yb) * 0.25 + 0.02);
      const pts = [
        [s.y0, s.w * 0.9], [s.y0 + 0.1, s.w], [(s.y0 + s.yb) / 2 + 0.05, s.w * 1.0], [s.yb, s.w * 0.97],
        [s.yb + (s.yt - s.yb) * 0.55, s.tw + (s.w * 0.97 - s.tw) * 0.4], [s.yt, s.tw], [s.yt + crown * 0.7, s.tw * 0.5], [s.yt + crown, 0],
      ];
      return pts;
    };
    const R = st.map(ring);
    const NP = R[0].length;
    const pos = (i, k, side) => [st[i].x, R[i][k][0], R[i][k][1] * side];
    // vertex normals: cross of the along-body tangent and the around-ring tangent
    const nrm = (i, k, side) => {
      const i0 = Math.max(0, i - 1), i1 = Math.min(st.length - 1, i + 1);
      const k0 = Math.max(0, k - 1), k1 = Math.min(NP - 1, k + 1);
      const ta = [st[i1].x - st[i0].x, R[i1][k][0] - R[i0][k][0], (R[i1][k][1] - R[i0][k][1]) * side];
      const tr = [0, R[i][k1][0] - R[i][k0][0], (R[i][k1][1] - R[i][k0][1]) * side];
      let n = [ta[1] * tr[2] - ta[2] * tr[1], ta[2] * tr[0] - ta[0] * tr[2], ta[0] * tr[1] - ta[1] * tr[0]];
      if (side < 0) n = n.map(v => -v);
      // must point outwards (+z on the left side, up at the crown)
      const out = [0, R[i][k][0] - (st[i].y0 + st[i].yt) / 2, R[i][k][1] * side];
      if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map(v => -v);
      const l = Math.hypot(...n) || 1; return n.map(v => v / l);
    };
    for (let i = 0; i < st.length - 1; i++) {
      const gl = st[i].glass && st[i + 1].glass ? st[i].glass : null;
      for (let k = 0; k < NP - 1; k++) {
        const isSide = k === 3 || k === 4, isTop = k >= 5;
        const glass = (gl === 'side' || gl === 'both') && isSide || (gl === 'top' || gl === 'both') && isTop;
        const col = glass ? GLASS : paint, part = glass ? 4 : 1;
        for (const side of [1, -1]) {
          const a = pos(i, k, side), b = pos(i + 1, k, side), c = pos(i + 1, k + 1, side), d = pos(i, k + 1, side);
          const na = nrm(i, k, side), nb = nrm(i + 1, k, side), nc = nrm(i + 1, k + 1, side), nd = nrm(i, k + 1, side);
          if (side > 0) this.quadN(a, b, c, d, na, nb, nc, nd, col, part); else this.quadN(a, d, c, b, na, nd, nc, nb, col, part);
        }
      }
      // underside
      const u0 = pos(i, 0, 1), u1 = pos(i + 1, 0, 1), u2 = pos(i + 1, 0, -1), u3 = pos(i, 0, -1);
      this.quad(u0, u3, u2, u1, TRIM, 0);
    }
    if (endCaps) for (const [i, dir] of [[0, -1], [st.length - 1, 1]]) {
      const c = [st[i].x, (st[i].y0 + st[i].yt) / 2, 0];
      const full = [];
      for (let k = 0; k < NP; k++) full.push(pos(i, k, 1));
      for (let k = NP - 1; k >= 0; k--) full.push(pos(i, k, -1));
      for (let k = 0; k < full.length; k++) {
        const p = full[k], q = full[(k + 1) % full.length];
        if (dir > 0) this.tri(c, q, p, paint, 1); else this.tri(c, p, q, paint, 1);
      }
    }
  }
  /** tyre with sidewall + rim with spokes, wheel arch shadow on the body side */
  wheel(x, z, r, w, sides = 10, arch = true) {
    if (this.lod) sides = Math.min(sides, 8);
    const y = r, so = Math.sign(z) || 1;
    const zo = z + so * w / 2, zi = z - so * w / 2;
    const p = (a, rr, zz) => [x + Math.cos(a) * rr, y + Math.sin(a) * rr, zz];
    for (let k = 0; k < sides; k++) {
      const a0 = k / sides * Math.PI * 2, a1 = (k + 1) / sides * Math.PI * 2;
      // tread (slightly rounded: two bands)
      const zm = z + so * w * 0.3;
      if (so > 0) { this.quad(p(a0, r, zi), p(a1, r, zi), p(a1, r, zm), p(a0, r, zm), TYRE); this.quad(p(a0, r, zm), p(a1, r, zm), p(a1, r * 0.95, zo), p(a0, r * 0.95, zo), TYRE); }
      else { this.quad(p(a0, r, zm), p(a1, r, zm), p(a1, r, zi), p(a0, r, zi), TYRE); this.quad(p(a0, r * 0.95, zo), p(a1, r * 0.95, zo), p(a1, r, zm), p(a0, r, zm), TYRE); }
      // sidewall ring
      const s0 = [p(a0, r * 0.95, zo), p(a1, r * 0.95, zo), p(a1, r * 0.66, zo + so * 0.005), p(a0, r * 0.66, zo + so * 0.005)];
      if (so > 0) this.quad(s0[0], s0[1], s0[2], s0[3], TYRE); else this.quad(s0[3], s0[2], s0[1], s0[0], TYRE);
      // rim: alternating spoke / dark slot
      const rc = k % 2 ? RIM : srgb(70, 72, 76);
      const c = [x, y, zo + so * 0.012], q0 = p(a0, r * 0.66, zo + so * 0.008), q1 = p(a1, r * 0.66, zo + so * 0.008);
      if (so > 0) this.tri(c, q0, q1, rc); else this.tri(c, q1, q0, rc);
    }
    if (arch) {
      // dark wheel-well half ring on the body side, just outside the paint
      const ra = r + 0.07, zz = zo - so * 0.004;
      for (let k = 0; k < 8; k++) {
        const a0 = k / 8 * Math.PI, a1 = (k + 1) / 8 * Math.PI;
        const A = p(a0, ra, zz), B = p(a1, ra, zz), C = p(a1, r * 0.98, zz), D = p(a0, r * 0.98, zz);
        if (so > 0) this.quad(A, B, C, D, srgb(18, 18, 20)); else this.quad(D, C, B, A, srgb(18, 18, 20));
      }
    }
  }
  /** headlights (front, part 2), taillights (rear, part 3), plate and grille */
  lights(xf, xr, y0, y1, zIn, zOut, grille = true) {
    for (const s of [-1, 1]) {
      const a = Math.min(zIn * s, zOut * s), b = Math.max(zIn * s, zOut * s);
      this.box(xf - 0.03, xf + 0.012, y0, y1, a, b, HEAD, 2, 'ftb' + (s > 0 ? 'l' : 'r'));
      this.box(xr - 0.012, xr + 0.03, y0, y1, a, b, TAIL, 3, 'ktb' + (s > 0 ? 'l' : 'r'));
    }
    this.box(xr - 0.014, xr + 0.02, y0 - 0.2, y0 - 0.06, -0.26, 0.26, PLATE, 0, 'k');
    this.box(xf - 0.02, xf + 0.014, y0 - 0.26, y0 - 0.12, -0.26, 0.26, PLATE, 0, 'f');
    if (grille) this.box(xf - 0.03, xf + 0.008, y0 - 0.02, y1, -zIn + 0.02, zIn - 0.02, srgb(22, 22, 24), 0, 'f');
  }
  mirrors(x, y, w) { for (const s of [-1, 1]) this.box(x - 0.06, x + 0.06, y, y + 0.13, s > 0 ? w : -w - 0.16, s > 0 ? w + 0.16 : -w, [1, 1, 1], 1); }
  /** thin dark seams on the sides (doors) */
  seams(xs, y0, y1, w) { if (this.lod) return; for (const x of xs) for (const s of [-1, 1]) this.box(x - 0.012, x + 0.012, y0, y1, s > 0 ? w : -w - 0.004, s > 0 ? w + 0.004 : -w, srgb(20, 20, 22), 0, s > 0 ? 'l' : 'r'); }
  /** low-poly sphere (helmet / head) */
  sphere(cx, cy, cz, r, col, part = 0, seg = 8, ring = 5) {
    const P = (i, j) => { const th = i / ring * Math.PI, ph = j / seg * Math.PI * 2; return [cx + r * Math.sin(th) * Math.cos(ph), cy + r * Math.cos(th), cz + r * Math.sin(th) * Math.sin(ph)]; };
    const N = (i, j) => { const q = P(i, j); return [(q[0] - cx) / r, (q[1] - cy) / r, (q[2] - cz) / r]; };
    for (let i = 0; i < ring; i++) for (let j = 0; j < seg; j++) this.quadN(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), N(i, j), N(i, j + 1), N(i + 1, j + 1), N(i + 1, j), col, part);
  }
  /** oriented box between two points (limbs, fork, frame tubes) */
  beam(a, b, t, col, part = 0) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, u = d.map(v => v / L);
    let s = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let v1 = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]]; const l1 = Math.hypot(...v1); v1 = v1.map(v => v / l1 * t / 2);
    let v2 = [u[1] * v1[2] - u[2] * v1[1], u[2] * v1[0] - u[0] * v1[2], u[0] * v1[1] - u[1] * v1[0]]; const l2 = Math.hypot(...v2); v2 = v2.map(v => v / l2 * t / 2);
    const C = (p, i, j) => [p[0] + v1[0] * i + v2[0] * j, p[1] + v1[1] * i + v2[1] * j, p[2] + v1[2] * i + v2[2] * j];
    const ca = [C(a, -1, -1), C(a, 1, -1), C(a, 1, 1), C(a, -1, 1)], cb = [C(b, -1, -1), C(b, 1, -1), C(b, 1, 1), C(b, -1, 1)];
    for (let k = 0; k < 4; k++) this.quad(ca[k], ca[(k + 1) % 4], cb[(k + 1) % 4], cb[k], col, part);
  }
  geometry() {
    const g = this.g.geometry();
    g.setAttribute('part', g.getAttribute('extra'));
    g.deleteAttribute('extra');
    return g;
  }
}

/** station list helper: [x, y0, yb, yt, wFrac, twFrac, glass] */
const ST = (W, rows) => rows.map(([x, y0, yb, yt, wf, tf, glass]) => ({ x, y0, yb, yt, w: W * wf, tw: W * tf, glass }));

export function carGeo(kind, lod = 0) {
  const v = new VB();
  v.lod = lod;
  const P = [1, 1, 1];
  if (kind === 'hatch' || kind === 'sedan' || kind === 'suv') {
    const W = kind === 'suv' ? 0.93 : 0.86;
    let st;
    if (kind === 'hatch') st = ST(W, [
      [-1.95, 0.32, 0.62, 0.66, 0.9, 0.7, null], [-1.9, 0.27, 0.78, 0.86, 0.97, 0.8, null], [-1.82, 0.27, 0.84, 1.1, 1.0, 0.76, 'top'],
      [-1.6, 0.27, 0.86, 1.4, 1.0, 0.72, 'both'], [-0.2, 0.27, 0.88, 1.45, 1.0, 0.72, 'side'], [0.55, 0.27, 0.88, 1.38, 1.0, 0.74, 'both'],
      [1.05, 0.27, 0.86, 0.9, 1.0, 0.82, null], [1.7, 0.27, 0.8, 0.82, 0.98, 0.8, null], [1.9, 0.3, 0.7, 0.72, 0.92, 0.75, null], [1.97, 0.36, 0.58, 0.6, 0.84, 0.7, null],
    ]);
    else if (kind === 'sedan') st = ST(W, [
      [-2.2, 0.34, 0.66, 0.7, 0.9, 0.72, null], [-2.12, 0.27, 0.82, 0.88, 0.97, 0.82, null], [-1.65, 0.27, 0.88, 0.95, 1.0, 0.84, null],
      [-1.25, 0.27, 0.89, 0.98, 1.0, 0.8, 'top'], [-0.8, 0.27, 0.9, 1.4, 1.0, 0.72, 'both'], [0.2, 0.27, 0.9, 1.43, 1.0, 0.72, 'side'],
      [0.95, 0.27, 0.88, 0.95, 1.0, 0.8, 'both'], [1.7, 0.27, 0.82, 0.86, 0.99, 0.82, null], [2.1, 0.3, 0.72, 0.74, 0.93, 0.76, null], [2.21, 0.36, 0.58, 0.6, 0.84, 0.7, null],
    ]);
    else st = ST(W, [
      [-2.2, 0.42, 0.78, 0.82, 0.92, 0.75, null], [-2.14, 0.36, 0.98, 1.15, 0.98, 0.84, 'top'], [-2.0, 0.36, 1.02, 1.72, 1.0, 0.78, 'both'],
      [0.3, 0.36, 1.04, 1.76, 1.0, 0.78, 'side'], [0.9, 0.36, 1.02, 1.12, 1.0, 0.84, 'both'], [1.75, 0.36, 0.98, 1.02, 0.99, 0.86, null],
      [2.12, 0.4, 0.88, 0.9, 0.94, 0.8, null], [2.22, 0.46, 0.7, 0.72, 0.86, 0.72, null],
    ]);
    v.loft(st, P);
    const L = st[st.length - 1].x, Lr = -st[0].x;
    // bumpers (dark plastic lower band)
    v.box(L - 0.18, L + 0.02, 0.26, 0.44, -W * 0.88, W * 0.88, TRIM, 0, 'tfrl');
    v.box(-Lr - 0.02, -Lr + 0.18, 0.26, 0.44, -W * 0.88, W * 0.88, TRIM, 0, 'tkrl');
    const yl = kind === 'suv' ? 0.78 : 0.66;
    v.lights(L - 0.005, -Lr + 0.005, yl, yl + 0.13, W * 0.42, W * 0.8);
    v.mirrors(kind === 'suv' ? 0.75 : 0.85, kind === 'suv' ? 1.02 : 0.88, W * 0.98);
    v.seams(kind === 'hatch' ? [0.7, -0.45] : kind === 'sedan' ? [0.85, -0.2, -1.15] : [0.85, -0.3, -1.6], 0.32, kind === 'suv' ? 1.02 : 0.88, W * 1.0);
    const wr = kind === 'suv' ? 0.37 : 0.31, wf = L - 0.68, wb = -Lr + 0.68;
    for (const x of [wf, wb]) for (const z of [W - 0.1, -W + 0.1]) v.wheel(x, z, wr, 0.22);
    if (kind === 'suv') { v.box(-1.6, 0.4, 1.78, 1.82, W * 0.62, W * 0.68, TRIM); v.box(-1.6, 0.4, 1.78, 1.82, -W * 0.68, -W * 0.62, TRIM); } // roof rails
  } else if (kind === 'pickup') {
    const W = 0.9;
    v.loft(ST(W, [
      [-0.45, 0.32, 0.98, 1.05, 1.0, 0.85, null], [-0.4, 0.32, 1.0, 1.62, 1.0, 0.76, 'both'], [0.55, 0.32, 1.0, 1.66, 1.0, 0.76, 'side'],
      [1.15, 0.32, 0.98, 1.06, 1.0, 0.85, 'both'], [1.95, 0.32, 0.94, 0.98, 0.99, 0.86, null], [2.25, 0.38, 0.8, 0.82, 0.92, 0.78, null], [2.32, 0.46, 0.62, 0.64, 0.85, 0.72, null],
    ]), P);
    // open bed (cargo box) with walls and tailgate
    v.box(-2.3, -0.45, 0.32, 0.6, -W, W, TRIM, 0, 'tkrl');
    v.box(-2.3, -0.45, 0.6, 1.0, W - 0.07, W, P, 1, 'tkrl');
    v.box(-2.3, -0.45, 0.6, 1.0, -W, -W + 0.07, P, 1, 'tkrl');
    v.box(-2.3, -2.22, 0.45, 1.0, -W, W, P, 1, 'tkfrl');
    v.box(-0.5, -0.45, 0.6, 1.0, -W, W, P, 1, 'tk');
    v.box(2.25, 2.36, 0.3, 0.5, -W * 0.9, W * 0.9, TRIM, 0, 'tfrl');
    v.lights(2.32, -2.31, 0.72, 0.9, W * 0.42, W * 0.82);
    v.mirrors(1.0, 1.02, W);
    v.seams([1.0, 0.25], 0.36, 1.0, W);
    for (const x of [1.55, -1.55]) for (const z of [W - 0.1, -W + 0.1]) v.wheel(x, z, 0.37, 0.25);
  } else if (kind === 'moto') {
    const DARK = srgb(30, 30, 32), JEANS = srgb(52, 66, 100), SHIRT = [srgb(200, 60, 40), srgb(240, 240, 235), srgb(40, 40, 44), srgb(40, 90, 160)][0], SKIN = srgb(180, 130, 100);
    for (const zz of [0.001, -0.001]) { v.wheel(0.66, zz, 0.3, 0.1, 12, false); v.wheel(-0.66, zz, 0.3, 0.11, 12, false); }
    // fork + frame + swingarm
    v.beam([0.66, 0.3, 0.06], [0.48, 0.92, 0.07], 0.05, CHROME); v.beam([0.66, 0.3, -0.06], [0.48, 0.92, -0.07], 0.05, CHROME);
    v.beam([0.48, 0.88, 0], [-0.2, 0.62, 0], 0.08, DARK); v.beam([-0.66, 0.3, 0.08], [-0.05, 0.42, 0.08], 0.05, DARK); v.beam([-0.66, 0.3, -0.08], [-0.05, 0.42, -0.08], 0.05, DARK);
    // engine block, exhaust, fenders
    v.box(-0.2, 0.25, 0.25, 0.55, -0.12, 0.12, srgb(70, 72, 76));
    v.beam([0.1, 0.3, -0.13], [-0.75, 0.42, -0.17], 0.08, CHROME);
    v.box(0.5, 0.86, 0.6, 0.64, -0.07, 0.07, P, 1); v.box(-0.9, -0.5, 0.64, 0.68, -0.08, 0.08, P, 1);
    // tank (paint) + seat + tail
    v.loft(ST(0.15, [[-0.05, 0.62, 0.74, 0.82, 0.8, 0.6, null], [0.15, 0.62, 0.78, 0.92, 1.0, 0.75, null], [0.42, 0.66, 0.8, 0.9, 0.85, 0.6, null]]), P);
    v.box(-0.6, -0.05, 0.72, 0.8, -0.13, 0.13, SEAT);
    v.box(-0.85, -0.6, 0.66, 0.78, -0.1, 0.1, P, 1);
    v.box(-0.88, -0.84, 0.7, 0.76, -0.06, 0.06, TAIL, 3, 'k');
    // handlebar, headlight, mirrors
    v.beam([0.46, 1.0, -0.34], [0.46, 1.0, 0.34], 0.03, TRIM);
    v.box(0.5, 0.64, 0.82, 0.96, -0.08, 0.08, P, 1); v.box(0.64, 0.66, 0.84, 0.94, -0.06, 0.06, HEAD, 2, 'f');
    // rider: legs, torso, arms, helmet
    for (const s of [-1, 1]) {
      v.beam([-0.25, 0.84, s * 0.13], [0.15, 0.82, s * 0.2], 0.15, JEANS);        // thigh
      v.beam([0.15, 0.82, s * 0.2], [0.05, 0.4, s * 0.2], 0.13, JEANS);            // shin
      v.box(0.0, 0.22, 0.3, 0.42, s > 0 ? 0.14 : -0.26, s > 0 ? 0.26 : -0.14, DARK); // shoe
      v.beam([-0.12, 1.38, s * 0.2], [0.18, 1.12, s * 0.24], 0.1, SHIRT);          // upper arm
      v.beam([0.18, 1.12, s * 0.24], [0.44, 1.02, s * 0.3], 0.09, SKIN);           // forearm
    }
    v.beam([-0.28, 0.86, 0], [-0.12, 1.42, 0], 0.36, SHIRT);                      // torso
    v.sphere(-0.06, 1.6, 0, 0.15, P, 1);                                         // helmet (paint colour)
    v.box(0.05, 0.1, 1.54, 1.64, -0.1, 0.1, GLASS, 4);                             // visor
  } else if (kind === 'bike') {
    const DARK = srgb(30, 30, 32), SKIN = srgb(180, 130, 100), JEANS = srgb(52, 66, 100);
    // thin wheels (tyre ring + spokes look)
    for (const wx of [0.55, -0.55]) for (const zz of [0.02, -0.02]) {
      const r = 0.34, n = 12;
      for (let k = 0; k < n; k++) {
        const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
        const P = (a, rr) => [wx + Math.cos(a) * rr, r + Math.sin(a) * rr, zz];
        if (zz > 0) v.quad(P(a0, r), P(a1, r), P(a1, r * 0.86), P(a0, r * 0.86), TYRE); else v.quad(P(a0, r * 0.86), P(a1, r * 0.86), P(a1, r), P(a0, r), TYRE);
      }
      v.beam([wx, 0.34 - 0.3, zz * 0.5], [wx, 0.34 + 0.3, zz * 0.5], 0.012, RIM); v.beam([wx - 0.3, 0.34, zz * 0.5], [wx + 0.3, 0.34, zz * 0.5], 0.012, RIM);
    }
    // frame (paint colour), fork, handlebar, seat
    v.beam([-0.55, 0.34, 0], [-0.05, 0.38, 0], 0.035, P, 1); v.beam([-0.05, 0.38, 0], [0.38, 0.78, 0], 0.035, P, 1);
    v.beam([-0.55, 0.34, 0], [-0.18, 0.82, 0], 0.035, P, 1); v.beam([-0.18, 0.82, 0], [0.38, 0.8, 0], 0.035, P, 1);
    v.beam([-0.05, 0.38, 0], [-0.18, 0.82, 0], 0.035, P, 1); v.beam([0.55, 0.34, 0], [0.4, 0.9, 0], 0.03, CHROME);
    v.beam([0.4, 0.92, -0.25], [0.4, 0.92, 0.25], 0.025, DARK); v.box(-0.28, -0.08, 0.86, 0.92, -0.07, 0.07, SEAT);
    // rider
    for (const sd of [-1, 1]) {
      v.beam([-0.15, 0.92, sd * 0.1], [0.05, 0.62, sd * 0.12], 0.12, JEANS); v.beam([0.05, 0.62, sd * 0.12], [-0.02, 0.22, sd * 0.12], 0.1, JEANS);
      v.beam([-0.05, 1.38, sd * 0.17], [0.38, 0.95, sd * 0.24], 0.08, SKIN);
    }
    v.beam([-0.18, 0.92, 0], [-0.02, 1.45, 0], 0.3, P, 1);   // shirt (instance colour)
    v.sphere(0.03, 1.6, 0, 0.11, SKIN, 0, 8, 4);
    v.box(-0.06, 0.14, 1.66, 1.72, -0.1, 0.1, DARK);           // cap
  } else if (kind === 'bus') {
    const L = 6.0, W = 1.27;
    v.loft(ST(W, [
      [-L, 0.42, 1.3, 3.12, 1.0, 0.93, null], [-L + 0.5, 0.42, 1.45, 3.2, 1.0, 0.95, 'side'], [L - 0.7, 0.42, 1.45, 3.2, 1.0, 0.95, 'side'], [L - 0.15, 0.42, 1.25, 3.1, 1.0, 0.93, null], [L, 0.45, 1.0, 2.9, 0.98, 0.9, null],
    ]), P);
    v.box(L - 0.02, L + 0.01, 1.2, 2.75, -W + 0.12, W - 0.12, GLASS, 4, 'f');                                 // windscreen
    v.box(-L - 0.01, -L + 0.02, 1.7, 2.8, -W + 0.2, W - 0.2, GLASS, 4, 'k');
    for (let x = -L + 1.3; x < L - 0.8; x += 1.6) for (const s of [-1, 1]) v.box(x - 0.06, x + 0.06, 1.45, 2.85, s > 0 ? W * 0.99 : -W * 0.99 - 0.01, s > 0 ? W * 0.99 + 0.01 : -W * 0.99, P, 1, s > 0 ? 'l' : 'r'); // window pillars
    for (const s of [-1, 1]) v.box(-L + 0.1, L - 0.1, 0.95, 1.2, s * W - 0.02, s * W + 0.02, srgb(250, 200, 40), 0, s > 0 ? 'l' : 'r'); // livery stripe
    v.box(L - 1.6, L - 0.5, 0.45, 2.8, -W - 0.015, -W + 0.01, GLASS, 4, 'r');                              // front door (right side)
    v.box(-2.0, 1.0, 3.2, 3.45, -0.8, 0.8, srgb(210, 210, 210));
    v.box(L - 0.03, L + 0.03, 2.82, 3.02, -W + 0.2, W - 0.2, srgb(240, 160, 30), 2, 'f');
    v.lights(L + 0.01, -L - 0.01, 0.7, 0.92, W * 0.6, W * 0.9);
    v.mirrors(L - 0.2, 2.2, W);
    for (const x of [L - 1.5, -L + 2.1]) for (const z of [W - 0.12, -W + 0.12]) v.wheel(x, z, 0.5, 0.3, 12);
  } else if (kind === 'truck') {
    const W = 1.22;
    v.loft(ST(W, [[2.2, 0.55, 1.6, 2.65, 1.0, 0.92, null], [2.3, 0.55, 1.62, 2.7, 1.0, 0.92, 'side'], [3.55, 0.55, 1.6, 2.68, 1.0, 0.92, 'both'], [3.95, 0.6, 1.4, 1.5, 0.98, 0.9, null]]), P);
    v.box(-3.9, 2.05, 0.95, 3.45, -W - 0.05, W + 0.05, srgb(214, 210, 200), 0);  // cargo box
    for (let x = -3.6; x < 2; x += 0.7) for (const s of [-1, 1]) v.box(x - 0.03, x + 0.03, 0.95, 3.45, s > 0 ? W + 0.05 : -W - 0.07, s > 0 ? W + 0.07 : -W - 0.05, srgb(180, 176, 168), 0, s > 0 ? 'l' : 'r');
    v.box(-3.9, 3.9, 0.55, 0.95, -W + 0.2, W - 0.2, TRIM);
    v.box(3.9, 4.0, 0.5, 0.8, -W, W, TRIM, 0, 'tfrl');
    v.lights(3.96, -3.92, 0.85, 1.05, W * 0.55, W * 0.88);
    v.mirrors(3.6, 2.1, W);
    for (const x of [3.05, -1.8, -3.0]) for (const z of [W - 0.15, -W + 0.15]) v.wheel(x, z, 0.52, 0.34, 12);
  }
  const g = v.geometry();
  g.computeBoundingSphere();
  return g;
}

const DIMS = { hatch: 3.9, sedan: 4.4, suv: 4.4, pickup: 4.5, moto: 2.0, bike: 1.8, bus: 12, truck: 7.8 };
const PAINT = [[[240, 240, 238], 34], [[178, 180, 184], 22], [[24, 24, 26], 14], [[96, 98, 102], 12], [[150, 24, 22], 7], [[22, 52, 110], 4], [[200, 190, 170], 3], [[40, 80, 50], 2], [[230, 170, 30], 2]];
function paint(r) {
  let t = r * 100;
  for (const [c, w] of PAINT) { if (t < w) return c; t -= w; }
  return PAINT[0][0];
}

function vehicleMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uLights = uniforms.uLights;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float part;\nvarying float vPart;')
      .replace('#include <color_vertex>', `
  vColor = vec3(1.0);
#ifdef USE_COLOR
  vColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
  if (part > 0.5 && part < 1.5) vColor *= instanceColor;
#endif
  vPart = part;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart;\nuniform float uLights;')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  if (vPart > 3.5) metalnessFactor = 0.2;
  else if (vPart > 0.5 && vPart < 1.5) metalnessFactor = 0.45;
  else metalnessFactor = 0.05;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  if (vPart > 3.5) roughnessFactor = 0.06;
  else if (vPart > 0.5 && vPart < 1.5) roughnessFactor = 0.3;
  else roughnessFactor = 0.75;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (vPart > 1.5 && vPart < 3.5) {
    float head = step(vPart, 2.5);
    totalEmissiveRadiance += mix(vec3(1.6, 0.05, 0.03) * 0.8, vec3(2.4, 2.3, 2.0), head) * uLights;
  }`);
  };
  m.customProgramCacheKey = () => 'vehicle';
  return m;
}

export class Traffic {
  constructor(city, T, roadH, day, Q) {
    this.T = T; this.roadH = roadH; this.day = day;
    this.group = new THREE.Group();
    this.group.name = 'transito';
    this.mesh = this.group; // legacy name used by the UI toggle
    const R = this.R = rng(9001);
    // ------------------------------------------------------------ graph
    // Every road is split into edges at each junction vertex (also where a street meets another one
    // in the middle of its polyline), so cars can turn everywhere. Dead ends are pruned from the
    // moving-car network: cars never have to turn around on the spot (that made them "blink").
    const ok = r => !['footway', 'path', 'track', 'steps', 'cycleway', 'pedestrian'].includes(r.hw) && r.p.length > 1 && !(r.s === 'dirt' && r.hw === 'service')
      && r.p.every(([x, z]) => T.inside(x, z, 3));
    const key = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
    const src = city.roads.filter(ok);
    const use = new Map();
    for (const r of src) { const seen = new Set(); for (const p of r.p) { const k = key(p); if (!seen.has(k)) { seen.add(k); use.set(k, (use.get(k) || 0) + 1); } } }
    const mkEdge = (r, p) => {
      const len = [];
      let tot = 0;
      for (let i = 0; i < p.length - 1; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); len.push(l); tot += l; }
      const speed = r.hw === 'trunk' ? 14 : r.hw === 'tertiary' || r.hw === 'trunk_link' ? 10 : r.ring ? 6 : r.s === 'paver' ? 7.5 : 8.5;
      const cum = [0]; for (const l of len) cum.push(cum[cum.length - 1] + l);
      return { r, p, len, cum, tot, speed, oneway: !!r.o, w: r.w || 6, cars: [] };
    };
    this.roads = [];
    for (const r of src) {
      let st = 0;
      for (let i = 1; i < r.p.length; i++) {
        if (i === r.p.length - 1 || use.get(key(r.p[i])) > 1) {
          const e = mkEdge(r, r.p.slice(st, i + 1));
          if (e.tot > 0.5) this.roads.push(e);
          st = i;
        }
      }
    }
    this.key = key;
    const buildNodes = live => {
      const nodes = new Map();
      this.roads.forEach((rd, i) => {
        if (live && !live[i]) return;
        for (const [end, k] of [[0, key(rd.p[0])], [1, key(rd.p[rd.p.length - 1])]]) {
          let a = nodes.get(k); if (!a) nodes.set(k, a = []);
          a.push({ i, end });
        }
      });
      return nodes;
    };
    // prune dead ends (iteratively) for the moving traffic
    const live = this.roads.map(() => true);
    for (let it = 0; it < 50; it++) {
      const nodes = buildNodes(live);
      let changed = false;
      this.roads.forEach((rd, i) => {
        if (!live[i]) return;
        const out = endK => (nodes.get(endK) || []).filter(o => o.i !== i && !(this.roads[o.i].oneway && o.end === 1)).length;
        const a = key(rd.p[0]), b = key(rd.p[rd.p.length - 1]);
        const dead = rd.oneway ? out(b) === 0 : (out(a) === 0 || out(b) === 0);
        if (dead) { live[i] = false; changed = true; }
      });
      if (!changed) break;
    }
    this.live = live;
    this.nodes = buildNodes(live);
    // ------------------------------------------------------------ vehicles
    this.uniforms = { uLights: { value: 0 } };
    const mat = vehicleMaterial(this.uniforms);
    this.kinds = ['hatch', 'sedan', 'suv', 'pickup', 'moto', 'bike', 'bus', 'truck'];
    const nMove = { low: 20, medium: 40, high: 60, ultra: 80 }[Q];
    const nPark = { low: 40, medium: 90, high: 150, ultra: 200 }[Q];
    const pick = () => { const t = R(); return t < 0.28 ? 'hatch' : t < 0.44 ? 'sedan' : t < 0.55 ? 'suv' : t < 0.66 ? 'pickup' : t < 0.88 ? 'moto' : 'bike'; };
    // moving cars
    this.cars = [];
    const trunkRoads = this.roads.filter((x, i) => live[i] && x.r.hw === 'trunk');
    const mainRoads = this.roads.filter((x, i) => live[i] && ['trunk', 'tertiary'].includes(x.r.hw));
    const weights = this.roads.map((x, i) => live[i] ? x.tot * (x.r.hw === 'trunk' ? 3 : x.r.hw === 'tertiary' ? 2 : x.r.s === 'dirt' ? 0.3 : 1) : 0);
    const wsum = weights.reduce((a, b) => a + b, 0);
    const randRoad = () => { let t = R() * wsum; for (let i = 0; i < weights.length; i++) { t -= weights[i]; if (t <= 0) return i; } return 0; };
    for (let k = 0; k < nMove; k++) {
      let kind = pick(), ri = randRoad();
      if (k < 3 && mainRoads.length) { kind = 'bus'; ri = this.roads.indexOf(mainRoads[Math.floor(R() * mainRoads.length)]); }
      else if (k < 8 && trunkRoads.length) { kind = 'truck'; ri = this.roads.indexOf(trunkRoads[Math.floor(R() * trunkRoads.length)]); }
      const rd = this.roads[ri];
      const dir = rd.oneway ? 1 : (R() < 0.5 ? 1 : -1);
      const c = { kind, ri, dir, s: R() * rd.tot, v: rd.speed * (0.7 + R() * 0.3), vmax: 0.8 + R() * 0.35, yaw: 0, pos: new THREE.Vector3(), len: DIMS[kind] };
      const col = kind === 'bus' ? ([[230, 230, 228], [32, 92, 160], [220, 120, 30]][k % 3]) : kind === 'truck' ? [[240, 240, 238], [200, 40, 30], [30, 70, 150]][k % 3] : paint(R());
      c.color = new THREE.Color().setRGB(...srgb(...col));
      rd.cars.push(c);
      this.cars.push(c);
      c.next = this._pick(c);
    }
    // parked cars: along the kerb of residential / paved streets
    this.parked = [];
    const parkable = this.roads.filter(x => ['residential', 'tertiary', 'unclassified'].includes(x.r.hw) && x.r.s !== 'dirt' && x.w >= 6 && !x.r.b && !x.r.ring && x.tot > 24);
    const noPark = globalThis.__noPark;
    let guard = 0;
    while (this.parked.length < nPark && guard++ < nPark * 20 && parkable.length) {
      const rd = parkable[Math.floor(R() * parkable.length)];
      const s = 10 + R() * Math.max(0, rd.tot - 20);
      const side = R() < 0.5 ? 1 : -1;
      const at = this.at(rd, s, side * (rd.w / 2 - 1.05));
      if (noPark && noPark(at.x, at.z)) continue;
      if (this.parked.some(p => Math.hypot(p.x - at.x, p.z - at.z) < 6)) continue;
      const kind = R() < 0.12 ? 'moto' : (k => (k === 'moto' || k === 'bike') ? 'hatch' : k)(pick());
      this.parked.push({ kind, x: at.x, z: at.z, yaw: Math.atan2(-at.dz * side, at.dx * side) + (R() - 0.5) * 0.04, color: new THREE.Color().setRGB(...srgb(...paint(R()))) });
    }
    // instanced meshes per kind
    this.inst = {};
    this.instP = {};
    const counts = {}, countsP = {};
    for (const c of this.cars) counts[c.kind] = (counts[c.kind] || 0) + 1;
    for (const c of this.parked) countsP[c.kind] = (countsP[c.kind] || 0) + 1;
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    for (const kind of this.kinds) {
      const geo = (counts[kind] || countsP[kind]) ? carGeo(kind) : null;
      if (!geo) continue;
      if (counts[kind]) {
        const im = new THREE.InstancedMesh(geo, mat, counts[kind]);
        im.castShadow = false; im.receiveShadow = true;
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const blob = contactShadows(geo, counts[kind], kind === 'moto' || kind === 'bike' ? 0.4 : 0.6);
        this.inst[kind] = { im, n: 0, blob };
        this.group.add(im); this.group.add(blob);
      }
      if (countsP[kind]) {
        const im = new THREE.InstancedMesh(carGeo(kind, 1), mat, countsP[kind]); // parked: lighter model
        im.castShadow = Q === 'high' || Q === 'ultra'; im.receiveShadow = true;
        let n = 0;
        for (const p of this.parked) {
          if (p.kind !== kind) continue;
          q.setFromAxisAngle(up, p.yaw); v.set(p.x, T.at(p.x, p.z) + 0.1, p.z);
          M.compose(v, q, one); im.setMatrixAt(n, M); im.setColorAt(n, p.color); n++;
        }
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
    for (const c of this.cars) {
      const I = this.inst[c.kind];
      c.slot = I.n++;
      I.im.setColorAt(c.slot, c.color);
    }
    // head-light beams on the road (additive decals in front of each moving car)
    const beamGeo = new THREE.PlaneGeometry(9, 4.2).rotateX(-Math.PI / 2).translate(6.8, 0.25, 0);
    const beamTex = (() => {
      const c = document.createElement('canvas'); c.width = 128; c.height = 64;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(10, 32, 2, 30, 32, 110);
      gr.addColorStop(0, 'rgba(255,240,200,0.9)'); gr.addColorStop(0.5, 'rgba(255,230,180,0.25)'); gr.addColorStop(1, 'rgba(255,230,180,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
      return new THREE.CanvasTexture(c);
    })();
    this.beams = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 }), this.cars.length);
    this.beams.frustumCulled = false;
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.renderOrder = 4;
    this.group.add(this.beams);
    this.M = M; this.q = q; this.v = v; this.one = one; this.up = up;
    const sync = d => { this.uniforms.uLights.value = THREE.MathUtils.smoothstep(d.night, 0.25, 0.6); this.beams.visible = d.night > 0.4; };
    day.onChange(sync); sync(day);
    this.tick(0);
  }

  /** Point at distance s along road rd with lateral offset (positive = right of travel when dir=+1). */
  at(rd, s, off) {
    s = Math.max(0, Math.min(rd.tot - 1e-3, s));
    let i = 0;
    while (i < rd.len.length - 1 && s > rd.len[i]) { s -= rd.len[i]; i++; }
    const [ax, az] = rd.p[i], [bx, bz] = rd.p[i + 1];
    const L = rd.len[i] || 1, dx = (bx - ax) / L, dz = (bz - az) / L, t = Math.min(1, s / L);
    // right of travel direction (x forward, z south): right = (-dz, dx)
    return { x: ax + (bx - ax) * t - dz * off, z: az + (bz - az) * t + dx * off, dx, dz };
  }

  /** choose where a car goes at the end of its current edge */
  _pick(c) {
    const rd = this.roads[c.ri];
    const endP = c.dir > 0 ? rd.p[rd.p.length - 1] : rd.p[0];
    let opts = (this.nodes.get(this.key(endP)) || []).filter(o => o.i !== c.ri && !(this.roads[o.i].oneway && o.end === 1));
    if (!opts.length) return null;
    if (c.kind === 'truck' || c.kind === 'bus') {
      const main = opts.filter(o => ['trunk', 'trunk_link', 'tertiary'].includes(this.roads[o.i].r.hw));
      if (main.length) opts = main;
    }
    // avoid sharp U-like turns when there is another way
    const hx = c.dir > 0 ? endP[0] - rd.p[rd.p.length - 2][0] : endP[0] - rd.p[1][0];
    const hz = c.dir > 0 ? endP[1] - rd.p[rd.p.length - 2][1] : endP[1] - rd.p[1][1];
    const ang = o => { const nr = this.roads[o.i]; const q = o.end === 0 ? nr.p[1] : nr.p[nr.p.length - 2]; const dx = q[0] - endP[0], dz = q[1] - endP[1]; return (hx * dx + hz * dz) / (Math.hypot(hx, hz) * Math.hypot(dx, dz) || 1); };
    const good = opts.filter(o => ang(o) > -0.6);
    if (good.length) opts = good;
    const o = opts[Math.floor(this.R() * opts.length)];
    return { ri: o.i, dir: o.end === 0 ? 1 : -1 };
  }

  _lane(c, rd) { return c.kind === 'bike' ? Math.max(0.6, rd.w / 2 - 0.9) : c.kind === 'moto' ? Math.min(2.2, rd.w / 4 + 0.4) : rd.oneway ? (rd.r.ring ? 0.6 : 0) : Math.min(1.9, rd.w / 4); }

  /** like at(), but bends of the polyline are rounded (quadratic Bézier) so the lane never jumps */
  atSmooth(rd, s, off) {
    s = Math.max(0, Math.min(rd.tot - 1e-3, s));
    const n = rd.p.length, cum = rd.cum, len = rd.len;
    let i = 0;
    while (i < len.length - 1 && s > cum[i + 1]) i++;
    for (const k of [i, i + 1]) {
      if (k <= 0 || k >= n - 1) continue;
      const rc = Math.min(5, len[k - 1] * 0.45, len[k] * 0.45);
      if (rc < 0.2 || Math.abs(s - cum[k]) >= rc) continue;
      const a = this.at(rd, cum[k] - rc, off), b = this.at(rd, cum[k] + rc, off);
      const j0 = this.at(rd, cum[k] - 1e-4, off), j1 = this.at(rd, cum[k] + 1e-4, off);
      const P1x = (j0.x + j1.x) / 2, P1z = (j0.z + j1.z) / 2;
      const u = (s - (cum[k] - rc)) / (2 * rc), A = (1 - u) * (1 - u), M = 2 * u * (1 - u), C = u * u;
      const tx = 2 * (1 - u) * (P1x - a.x) + 2 * u * (b.x - P1x), tz = 2 * (1 - u) * (P1z - a.z) + 2 * u * (b.z - P1z), tl = Math.hypot(tx, tz) || 1;
      return { x: A * a.x + M * P1x + C * b.x, z: A * a.z + M * P1z + C * b.z, dx: tx / tl, dz: tz / tl };
    }
    return this.at(rd, s, off);
  }

  /** point at distance s from the start of travel on edge ri in direction dir, on the car's lane */
  _pt(c, ri, dir, s) {
    const rd = this.roads[ri];
    const p = this.atSmooth(rd, dir > 0 ? s : rd.tot - s, this._lane(c, rd) * dir);
    return [p.x, p.z];
  }

  _next(c) {
    const rd = this.roads[c.ri];
    const k = rd.cars.indexOf(c); if (k >= 0) rd.cars.splice(k, 1);
    if (!c.next) { c.next = { ri: c.ri, dir: -c.dir }; }
    c.prev = { ri: c.ri, dir: c.dir, rt: this._rt(c.ri, c.next.ri) };
    c.ri = c.next.ri; c.dir = c.next.dir;
    this.roads[c.ri].cars.push(c);
    c.next = this._pick(c);
  }

  _rt(a, b) { return Math.max(0.5, Math.min(6, this.roads[a].tot / 2.2, this.roads[b].tot / 2.2)); }

  tick(dt) {
    if (!this.group.visible) return;
    const { M, q, v, one, up } = this;
    let b = 0;
    const bez = (P0, P1, P2, u) => {
      const a = (1 - u) * (1 - u), m = 2 * u * (1 - u), cc = u * u;
      return [a * P0[0] + m * P1[0] + cc * P2[0], a * P0[1] + m * P1[1] + cc * P2[1],
        2 * (1 - u) * (P1[0] - P0[0]) + 2 * u * (P2[0] - P1[0]), 2 * (1 - u) * (P1[1] - P0[1]) + 2 * u * (P2[1] - P1[1])];
    };
    for (const c of this.cars) {
      const rd = this.roads[c.ri];
      // car following on the same edge, and into the next one
      let gap = 1e9;
      for (const o of rd.cars) {
        if (o === c || o.dir !== c.dir) continue;
        const d = o.s - c.s;
        if (d > 0 && d < gap) gap = d - (o.len + c.len) / 2;
      }
      const remaining = rd.tot - c.s;
      if (gap > 1e8 && c.next && remaining < 25) {
        for (const o of this.roads[c.next.ri].cars) if (o !== c && o.dir === c.next.dir) gap = Math.min(gap, remaining + o.s - (o.len + c.len) / 2);
      }
      let target = c.kind === 'bike' ? Math.min(rd.speed, 5.2) * c.vmax : rd.speed * c.vmax;
      if (c.next && remaining < 16) {
        // slow down for the turn: sharper turn -> slower
        const nr = this.roads[c.next.ri];
        const e0 = c.dir > 0 ? rd.p[rd.p.length - 1] : rd.p[0], e1 = c.dir > 0 ? rd.p[rd.p.length - 2] : rd.p[1];
        const n1 = c.next.dir > 0 ? nr.p[1] : nr.p[nr.p.length - 2];
        const ax = e0[0] - e1[0], az = e0[1] - e1[1], bx = n1[0] - e0[0], bz = n1[1] - e0[1];
        const cos = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
        if (cos < 0.9) target = Math.min(target, 3.2 + remaining * 0.35 + Math.max(0, cos) * 3);
      }
      if (gap < 18) target = Math.min(target, Math.max(0, (gap - 2.5) * 0.9));
      // slow down for quebra-molas
      if (this.bumps) {
        const hx = Math.cos(c.yaw), hz = -Math.sin(c.yaw);
        for (const bb of this.bumps) {
          const dx = bb[0] - c.pos.x, dz = bb[1] - c.pos.z;
          if (dx * dx + dz * dz > 1600) continue;
          const along = dx * hx + dz * hz, lat = Math.abs(dx * hz - dz * hx);
          if (along > -2 && along < 35 && lat < bb[4] + 1) target = Math.min(target, 2.2 + Math.max(0, along) * 0.3);
        }
      }
      // stop at closed level crossings / red lights
      if (this.blockers) {
        const hx = Math.cos(c.yaw), hz = -Math.sin(c.yaw);
        for (const bl of this.blockers) {
          if (!bl.closed) continue;
          const dx = bl.x - c.pos.x, dz = bl.z - c.pos.z;
          if (dx * dx + dz * dz > 3600) continue;
          const along = dx * hx + dz * hz, lat = Math.abs(dx * hz - dz * hx);
          if (along > 5 && along < 60 && lat < 7) target = Math.min(target, Math.max(0, (along - 12.5 - c.len / 2) * 0.8));
        }
      }
      c.v += Math.max(-6 * dt, Math.min(2.2 * dt, target - c.v));
      c.v = Math.max(0, c.v);
      c.s += c.v * dt;
      for (let g = 0; g < 4 && c.s >= this.roads[c.ri].tot; g++) { c.s -= this.roads[c.ri].tot; this._next(c); }
      const r2 = this.roads[c.ri];
      // position: straight along the edge, a smooth curve (quadratic Bézier) through every junction
      let x, z, hx, hz;
      const tot = r2.tot;
      const rtN = c.next ? this._rt(c.ri, c.next.ri) : 0;
      if (c.next && tot - c.s < rtN) {
        const P0 = this._pt(c, c.ri, c.dir, tot - rtN), J0 = this._pt(c, c.ri, c.dir, tot), J1 = this._pt(c, c.next.ri, c.next.dir, 0), P2 = this._pt(c, c.next.ri, c.next.dir, rtN);
        const r = bez(P0, [(J0[0] + J1[0]) / 2, (J0[1] + J1[1]) / 2], P2, (c.s - (tot - rtN)) / (2 * rtN));
        [x, z, hx, hz] = r;
      } else if (c.prev && c.s < c.prev.rt && this.roads[c.prev.ri]) {
        const pr = this.roads[c.prev.ri], rt = c.prev.rt;
        const P0 = this._pt(c, c.prev.ri, c.prev.dir, pr.tot - rt), J0 = this._pt(c, c.prev.ri, c.prev.dir, pr.tot), J1 = this._pt(c, c.ri, c.dir, 0), P2 = this._pt(c, c.ri, c.dir, rt);
        const r = bez(P0, [(J0[0] + J1[0]) / 2, (J0[1] + J1[1]) / 2], P2, 0.5 + c.s / (2 * rt));
        [x, z, hx, hz] = r;
      } else {
        const p = this.atSmooth(r2, c.dir > 0 ? c.s : tot - c.s, this._lane(c, r2) * c.dir);
        x = p.x; z = p.z; hx = p.dx * c.dir; hz = p.dz * c.dir;
      }
      if (hx * hx + hz * hz > 1e-8) {
        const yawT = Math.atan2(-hz, hx);
        let dy = yawT - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        c.yaw += dt > 0 ? dy * Math.min(1, dt * 12) : dy;
      }
      const y = this.roadH(r2.r, x, z) + (this.bumpH ? this.bumpH(x, z) : 0);
      c.pos.set(x, y, z);
      q.setFromAxisAngle(up, c.yaw);
      M.compose(c.pos, q, one);
      const I = this.inst[c.kind];
      I.im.setMatrixAt(c.slot, M);
      I.blob.setMatrixAt(c.slot, M);
      if (this.beams.visible) this.beams.setMatrixAt(b++, M);
    }
    for (const k in this.inst) { const I = this.inst[k]; I.im.count = I.blob.count = I.n; I.im.instanceMatrix.needsUpdate = true; I.blob.instanceMatrix.needsUpdate = true; }
    this.beams.count = b;
    this.beams.instanceMatrix.needsUpdate = true;
  }
}
