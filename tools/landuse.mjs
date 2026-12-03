// Uso do solo para o chão perto da câmera: quintal cimentado (R), terra batida (G) e grama (B),
// em pesos 0..255 numa grade de 2,5 m. A = quanto da cidade é "urbano" ali (0 = fica o satélite).
// Classificação: cor média do satélite na célula + distância às casas e às ruas.
import { pointInPoly } from './geom.mjs';

export function buildLanduse(meta, rgb, imgW, imgH, buildings, roads, cell = 2.5) {
  const W = Math.round((meta.XMAX - meta.XMIN) / cell), H = Math.round((meta.ZMAX - meta.ZMIN) / cell);
  const cx = c => meta.XMIN + (c + 0.5) * cell, cz = r => meta.ZMIN + (r + 0.5) * cell;
  // ---- building mask
  const inB = new Uint8Array(W * H);
  for (const b of buildings) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const [x, z] of b.p) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    const c0 = Math.max(0, Math.floor((x0 - meta.XMIN) / cell)), c1 = Math.min(W - 1, Math.floor((x1 - meta.XMIN) / cell));
    const r0 = Math.max(0, Math.floor((z0 - meta.ZMIN) / cell)), r1 = Math.min(H - 1, Math.floor((z1 - meta.ZMIN) / cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (pointInPoly(cx(c), cz(r), b.p)) inB[r * W + c] = 1;
  }
  // ---- road mask (carriageway + 2 m)
  const nearR = new Uint8Array(W * H);
  for (const rd of roads) {
    if (['footway', 'path', 'steps', 'track'].includes(rd.hw)) continue;
    const hw = (rd.w || 6) / 2 + 2;
    for (let i = 0; i < rd.p.length - 1; i++) {
      const [ax, az] = rd.p[i], [bx, bz] = rd.p[i + 1], L = Math.hypot(bx - ax, bz - az);
      for (let t = 0; t <= L; t += cell * 0.5) {
        const x = ax + (bx - ax) * t / (L || 1), z = az + (bz - az) * t / (L || 1);
        const k = Math.ceil(hw / cell);
        const c0 = Math.floor((x - meta.XMIN) / cell), r0 = Math.floor((z - meta.ZMIN) / cell);
        for (let r = r0 - k; r <= r0 + k; r++) for (let c = c0 - k; c <= c0 + k; c++) {
          if (r < 0 || c < 0 || r >= H || c >= W) continue;
          if (Math.hypot(cx(c) - x, cz(r) - z) <= hw) nearR[r * W + c] = 1;
        }
      }
    }
  }
  // ---- chamfer distance (metres) to the nearest building / road cell
  const dist = (mask) => {
    const D = new Float32Array(W * H).fill(1e6);
    for (let i = 0; i < W * H; i++) if (mask[i]) D[i] = 0;
    const a = cell, b = cell * Math.SQRT2;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c; let d = D[i];
      if (c > 0) d = Math.min(d, D[i - 1] + a);
      if (r > 0) { d = Math.min(d, D[i - W] + a); if (c > 0) d = Math.min(d, D[i - W - 1] + b); if (c < W - 1) d = Math.min(d, D[i - W + 1] + b); }
      D[i] = d;
    }
    for (let r = H - 1; r >= 0; r--) for (let c = W - 1; c >= 0; c--) {
      const i = r * W + c; let d = D[i];
      if (c < W - 1) d = Math.min(d, D[i + 1] + a);
      if (r < H - 1) { d = Math.min(d, D[i + W] + a); if (c < W - 1) d = Math.min(d, D[i + W + 1] + b); if (c > 0) d = Math.min(d, D[i + W - 1] + b); }
      D[i] = d;
    }
    return D;
  };
  const dB = dist(inB), dR = dist(nearR);
  const ss = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  // ---- classify
  const out = new Uint8Array(W * H * 4);
  const px = (meta.XMAX - meta.XMIN) / imgW, pz = (meta.ZMAX - meta.ZMIN) / imgH;
  const stats = { urban: 0, cement: 0, dirt: 0, grass: 0 };
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r * W + c;
    const urban = Math.max(1 - ss(22, 45, dB[i]), (1 - ss(6, 18, dR[i])) * (1 - ss(40, 90, dB[i])));
    if (urban < 0.02) continue;
    // mean satellite colour over the cell
    const x0 = Math.floor((cx(c) - cell / 2 - meta.XMIN) / px), x1 = Math.ceil((cx(c) + cell / 2 - meta.XMIN) / px);
    const y0 = Math.floor((cz(r) - cell / 2 - meta.ZMIN) / pz), y1 = Math.ceil((cz(r) + cell / 2 - meta.ZMIN) / pz);
    let R = 0, G = 0, B = 0, n = 0;
    for (let y = Math.max(0, y0); y < Math.min(imgH, y1); y++) for (let x = Math.max(0, x0); x < Math.min(imgW, x1); x++) {
      const k = (y * imgW + x) * 3; R += rgb[k]; G += rgb[k + 1]; B += rgb[k + 2]; n++;
    }
    if (!n) continue;
    R /= n * 255; G /= n * 255; B /= n * 255;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B), lum = 0.3 * R + 0.59 * G + 0.11 * B;
    const sat = mx > 0 ? (mx - mn) / mx : 0;
    const veg = Math.max(0, Math.min(1, (G - Math.max(R, B) * 0.94) * 14));
    const grey = (1 - ss(0.12, 0.3, sat)) * ss(0.32, 0.55, lum);              // bright, unsaturated: cement / laje
    const shadow = (1 - ss(0.12, 0.3, sat)) * (1 - ss(0.15, 0.3, lum));       // dark: shade next to the houses
    const nearHouse = 1 - ss(1.5, 5, dB[i]);
    let cem = Math.min(1, grey + shadow * nearHouse + nearHouse * 0.55);
    let gr = veg * (1 - nearHouse * 0.6);
    let dirt = Math.max(0, 1 - cem - gr);
    cem = Math.max(0, Math.min(1, cem * (1 - gr)));
    const s = cem + dirt + gr || 1;
    const q = v => Math.round(Math.max(0, Math.min(1, v)) * 15) * 17; // 16 levels: compresses well
    out[i * 4] = q(cem / s); out[i * 4 + 1] = q(dirt / s); out[i * 4 + 2] = q(gr / s); out[i * 4 + 3] = q(urban);
    stats.urban++; stats.cement += cem / s; stats.dirt += dirt / s; stats.grass += gr / s;
  }
  for (const k of ['cement', 'dirt', 'grass']) stats[k] = Math.round(stats[k] / Math.max(1, stats.urban) * 100) + '%';
  return { W, H, data: out, stats };
}
