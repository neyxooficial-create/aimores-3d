// Pedras do Rio Doce: o leito em Aimorés é um lajedo de granito com canais de água verde e
// corredeiras. A partir do satélite: células de rocha (bege/cinza), de água (verde escuro) e de
// espuma (branco). Matacões (boulders) nas bordas dos canais, nas corredeiras e alguns sobre o
// lajedo. Saída: [x, z, raio, altura relativa, rotação, tom] por pedra.
export function buildRocks(meta, rgb, imgW, imgH, waterTris, at, WL, opts = {}) {
  const step = opts.step || 2, max = opts.max || 5000;
  // raster of the river polygon (pre-triangulated water mesh)
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i < waterTris.length; i += 2) { x0 = Math.min(x0, waterTris[i]); x1 = Math.max(x1, waterTris[i]); z0 = Math.min(z0, waterTris[i + 1]); z1 = Math.max(z1, waterTris[i + 1]); }
  const W = Math.ceil((x1 - x0) / step) + 1, H = Math.ceil((z1 - z0) / step) + 1;
  const inR = new Uint8Array(W * H);
  for (let t = 0; t < waterTris.length; t += 6) {
    const ax = waterTris[t], az = waterTris[t + 1], bx = waterTris[t + 2], bz = waterTris[t + 3], cx = waterTris[t + 4], cz = waterTris[t + 5];
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / step)), c1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / step));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / step)), r1 = Math.min(H - 1, Math.ceil((Math.max(az, bz, cz) - z0) / step));
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const x = x0 + c * step, z = z0 + r * step;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
      if (l1 >= -0.01 && l2 >= -0.01 && l3 >= -0.01) inR[r * W + c] = 1;
    }
  }
  const px = (meta.XMAX - meta.XMIN) / imgW, pz = (meta.ZMAX - meta.ZMIN) / imgH;
  const cls = new Uint8Array(W * H); // 0 none, 1 water, 2 rock, 3 foam
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (!inR[r * W + c]) continue;
    const x = x0 + c * step, z = z0 + r * step;
    const ix = Math.floor((x - meta.XMIN) / px), iz = Math.floor((z - meta.ZMIN) / pz);
    if (ix < 0 || iz < 0 || ix >= imgW || iz >= imgH) continue;
    let R = 0, G = 0, B = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = Math.max(0, Math.min(imgH - 1, iz + dy)), xx = Math.max(0, Math.min(imgW - 1, ix + dx)), k = (yy * imgW + xx) * 3;
      R += rgb[k]; G += rgb[k + 1]; B += rgb[k + 2]; n++;
    }
    R /= n * 255; G /= n * 255; B /= n * 255;
    const lum = 0.3 * R + 0.59 * G + 0.11 * B, mx = Math.max(R, G, B), sat = mx ? (mx - Math.min(R, G, B)) / mx : 0;
    if (lum > 0.62 && sat < 0.18) cls[r * W + c] = 3;
    else if (G > R * 1.08 && lum < 0.42) cls[r * W + c] = 1;
    else if (R >= G * 0.92 && lum > 0.3) cls[r * W + c] = 2;
  }
  const near = (r, c, k, want) => { for (let dr = -k; dr <= k; dr++) for (let dc = -k; dc <= k; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && rr < H && cc < W && cls[rr * W + cc] === want) return true; } return false; };
  let seed = 12345; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cand = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const k = cls[r * W + c]; if (!k) continue;
    const x = x0 + c * step + (R() - 0.5) * step, z = z0 + r * step + (R() - 0.5) * step;
    if (k === 2) {
      const edge = near(r, c, 2, 1) || near(r, c, 2, 3);
      if (edge && R() < 0.4) cand.push([x, z, 0.7 + R() * 1.6, 0]);
      else if (!edge && R() < 0.012) cand.push([x, z, 1.6 + R() * 2.2, 1]);
    } else if (k === 3) { if (R() < 0.35) cand.push([x, z, 0.5 + R() * 1.0, 2]); }
    else if (k === 1 && near(r, c, 1, 3) && R() < 0.12) cand.push([x, z, 0.6 + R() * 0.9, 2]);
  }
  // thin out: no overlaps, at most `max`
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const G = new Map(), gk = (x, z) => Math.floor(x / 6) + ',' + Math.floor(z / 6);
  const out = [];
  for (const [x, z, r, kind] of cand) {
    if (out.length / 6 >= max) break;
    let ok = true;
    for (let dx = -1; dx <= 1 && ok; dx++) for (let dz = -1; dz <= 1 && ok; dz++) for (const q of G.get((Math.floor(x / 6) + dx) + ',' + (Math.floor(z / 6) + dz)) || []) if (Math.hypot(q[0] - x, q[1] - z) < (q[2] + r) * 0.8) { ok = false; break; }
    if (!ok) continue;
    const k = gk(x, z); if (!G.has(k)) G.set(k, []); G.get(k).push([x, z, r]);
    const ground = Math.max(at(x, z), WL - (kind === 2 ? 0.6 : 0.2));
    // y: how far the rock centre sits above the ground (partly buried)
    const lift = kind === 2 ? WL - ground + r * (0.05 + R() * 0.2) : r * (-0.15 + R() * 0.25);
    out.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(r * 100) / 100, Math.round((ground + lift) * 100) / 100, Math.round(R() * 628) / 100, Math.round(R() * 100) / 100);
  }
  const stats = { cells: W * H, water: cls.filter(v => v === 1).length, rock: cls.filter(v => v === 2).length, foam: cls.filter(v => v === 3).length, rocks: out.length / 6 };
  return { rocks: out, stats };
}
