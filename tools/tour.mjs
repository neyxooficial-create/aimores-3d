// Tour route: one continuous path that goes through every street of the map (no jumps).
//
//  1. streets clipped to the map, split into edges at every junction (shared vertex)
//  2. tiny disconnected pieces dropped; other pieces linked to the main network by the shortest
//     straight connection (the camera glides across, it never teleports)
//  3. greedy covering walk: keep going along an unvisited street (preferring the straightest
//     one); when the current junction has none left, take the shortest way (Dijkstra) to the
//     nearest junction that still has one
//  4. simplified (Douglas-Peucker 0.25 m) and returned as a flat [x, z, x, z, ...] array
//
// Usage: buildTour(roads, meta, start=[x, z]) -> { pts: Float32-friendly array, stats }

const DRIVE = new Set(['trunk', 'trunk_link', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'living_street']);

function clipToBox(p, x0, z0, x1, z1) {
  // keep the parts of a polyline inside the box (segments cut at the border)
  const ins = q => q[0] > x0 && q[0] < x1 && q[1] > z0 && q[1] < z1;
  const out = []; let cur = [];
  const cut = (a, b) => { // point where a->b crosses the border (a inside, b outside or vice versa)
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    for (const [pp, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dz, a[1] - z0], [dz, z1 - a[1]]]) {
      if (pp === 0) continue;
      const r = q / pp;
      if (pp < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
    }
    return [t0, t1];
  };
  for (let i = 0; i < p.length; i++) {
    const a = p[i], inA = ins(a);
    if (inA) cur.push(a);
    if (i === p.length - 1) break;
    const b = p[i + 1], inB = ins(b);
    if (inA !== inB) {
      const [t0, t1] = cut(a, b);
      const t = inA ? t1 : t0;
      const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (inA) { cur.push(q); out.push(cur); cur = []; } else cur = [q];
    }
  }
  if (cur.length) out.push(cur);
  return out.filter(c => c.length >= 2);
}

function dp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const a = pts[i], b = pts[j], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz;
    let best = -1, bd = eps;
    for (let k = i + 1; k < j; k++) {
      const p = pts[k];
      let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
      if (d > bd) { bd = d; best = k; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

export function buildTour(roads, meta, start = [0, 0]) {
  const M = 25, X0 = meta.XMIN + M, X1 = meta.XMAX - M, Z0 = meta.ZMIN + M, Z1 = meta.ZMAX - M;
  const key = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
  const lines = [];
  for (const r of roads) {
    if (!DRIVE.has(r.hw)) continue;
    for (const c of clipToBox(r.p, X0, Z0, X1, Z1)) lines.push({ r, p: c });
  }
  // vertex use count -> split at junctions
  const use = new Map();
  for (const l of lines) { const seen = new Set(); for (const p of l.p) { const k = key(p); if (!seen.has(k)) { seen.add(k); use.set(k, (use.get(k) || 0) + 1); } } }
  const nodes = new Map(); // key -> { id, x, z, edges: [] }
  const node = p => { const k = key(p); let n = nodes.get(k); if (!n) nodes.set(k, n = { id: nodes.size, x: p[0], z: p[1], edges: [] }); return n; };
  const edges = [];
  const addEdge = (pts, link = false) => {
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (L < 0.5) return;
    const a = node(pts[0]), b = node(pts[pts.length - 1]);
    const e = { id: edges.length, a, b, pts, L, link, done: false };
    edges.push(e); a.edges.push(e); if (b !== a) b.edges.push(e);
  };
  for (const l of lines) {
    let st = 0;
    for (let i = 1; i < l.p.length; i++) if (i === l.p.length - 1 || use.get(key(l.p[i])) > 1) { addEdge(l.p.slice(st, i + 1)); st = i; }
  }
  // ---- connected components
  const comp = new Map(); let nc = 0;
  for (const n of nodes.values()) {
    if (comp.has(n)) continue;
    const stack = [n]; comp.set(n, nc);
    while (stack.length) { const m = stack.pop(); for (const e of m.edges) for (const o of [e.a, e.b]) if (!comp.has(o)) { comp.set(o, nc); stack.push(o); } }
    nc++;
  }
  const compLen = new Array(nc).fill(0);
  for (const e of edges) compLen[comp.get(e.a)] += e.L;
  const main = compLen.indexOf(Math.max(...compLen));
  let dropped = 0, links = 0;
  for (const e of edges) if (compLen[comp.get(e.a)] < 120) { e.done = true; dropped += e.L; }
  // link every other kept component to the main network through its closest pair of nodes
  const byComp = new Map();
  for (const n of nodes.values()) { const c = comp.get(n); if (!byComp.has(c)) byComp.set(c, []); byComp.get(c).push(n); }
  const merged = new Set([main]);
  let pending = [...byComp.keys()].filter(c => c !== main && compLen[c] >= 120);
  while (pending.length) {
    let best = null;
    const mainNodes = [...nodes.values()].filter(n => merged.has(comp.get(n)));
    for (const c of pending) for (const a of byComp.get(c)) for (const b of mainNodes) {
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (!best || d < best.d) best = { d, a, b, c };
    }
    addEdge([[best.a.x, best.a.z], [best.b.x, best.b.z]], true);
    edges[edges.length - 1].done = true; // a connection, not a street to cover
    merged.add(best.c); links++;
    pending = pending.filter(c => c !== best.c);
  }
  // ---- covering walk
  const other = (e, n) => (e.a === n ? e.b : e.a);
  const ptsFrom = (e, n) => (e.a === n ? e.pts : e.pts.slice().reverse());
  const dirOut = (e, n) => { const p = ptsFrom(e, n); const q = p[Math.min(p.length - 1, 1)]; return Math.atan2(q[1] - p[0][1], q[0] - p[0][0]); };
  let cur = null, bd = 1e18;
  for (const n of nodes.values()) {
    if (!n.edges.some(e => !e.done)) continue;
    const d = Math.hypot(n.x - start[0], n.z - start[1]); if (d < bd) { bd = d; cur = n; }
  }
  const route = [[cur.x, cur.z]];
  const push = pts => { for (let i = 1; i < pts.length; i++) route.push(pts[i]); };
  let heading = null, walked = 0, repeat = 0, remaining = edges.filter(e => !e.done).length;
  const dijkstra = src => {
    const dist = new Map([[src, 0]]), prev = new Map(), done = new Set();
    const heap = [[0, src]];
    while (heap.length) {
      // small binary heap
      let mi = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[mi][0]) mi = i;
      const [d, n] = heap[mi]; heap[mi] = heap[heap.length - 1]; heap.pop();
      if (done.has(n)) continue; done.add(n);
      if (n !== src && n.edges.some(e => !e.done)) return { target: n, prev };
      for (const e of n.edges) {
        const o = other(e, n), nd = d + e.L;
        if (nd < (dist.get(o) ?? Infinity)) { dist.set(o, nd); prev.set(o, [n, e]); heap.push([nd, o]); }
      }
    }
    return null;
  };
  while (remaining > 0) {
    const open = cur.edges.filter(e => !e.done);
    if (open.length) {
      // the straightest continuation (or any, at the start)
      let e = open[0];
      if (heading !== null && open.length > 1) {
        let bdv = 1e9;
        for (const c of open) { let d = Math.abs(Math.atan2(Math.sin(dirOut(c, cur) - heading), Math.cos(dirOut(c, cur) - heading))); if (d < bdv) { bdv = d; e = c; } }
      }
      const p = ptsFrom(e, cur);
      push(p); walked += e.L; e.done = true; remaining--;
      const n = p.length; heading = Math.atan2(p[n - 1][1] - p[n - 2][1], p[n - 1][0] - p[n - 2][0]);
      cur = other(e, cur);
    } else {
      const r = dijkstra(cur);
      if (!r) break;
      const path = [];
      for (let n = r.target; n !== cur;) { const [pn, e] = r.prev.get(n); path.push([pn, e]); n = pn; }
      path.reverse();
      for (const [pn, e] of path) {
        const p = ptsFrom(e, pn); push(p); repeat += e.L;
        if (!e.done) { e.done = true; remaining--; walked += e.L; }
        const n = p.length; heading = Math.atan2(p[n - 1][1] - p[n - 2][1], p[n - 1][0] - p[n - 2][0]);
      }
      cur = r.target;
    }
  }
  const simple = dp(route, 0.25);
  let total = 0; for (let i = 1; i < simple.length; i++) total += Math.hypot(simple[i][0] - simple[i - 1][0], simple[i][1] - simple[i - 1][1]);
  return {
    pts: simple.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
    stats: { streets: Math.round(walked), repeated: Math.round(repeat), total: Math.round(total), dropped: Math.round(dropped), links, components: nc, points: simple.length },
  };
}
