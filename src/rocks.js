// Pedras do Rio Doce: matacões de granito arredondados pela água (instanciados, em blocos de
// 400 m para o recorte por câmera), parte molhada mais escura perto da linha d'água.
import * as THREE from 'three';
import { rng } from './util.js';

function boulderGeo(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position, R = rng(seed);
  const k1 = 1.5 + R() * 2, k2 = 2.5 + R() * 2, o = R() * 10;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.16 * Math.sin(x * k1 + o) * Math.sin(z * k2 + o * 0.7) + 0.08 * Math.sin(y * 5 + o * 1.3);
    // flattened, wider at the bottom (water-worn)
    p.setXYZ(i, x * n * (1.15 + 0.15 * (y < 0 ? 1 : 0)), y * n * 0.62, z * n * (0.95 + 0.25 * R()));
  }
  g.computeVertexNormals();
  return g;
}

function graniteTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = rng(321);
  g.fillStyle = '#b8ad9c'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const v = R(), x = R() * S, y = R() * S, s = 1 + R() * 2;
    g.fillStyle = v < 0.3 ? 'rgba(60,55,50,0.55)' : v < 0.55 ? 'rgba(235,230,220,0.5)' : v < 0.62 ? 'rgba(150,110,90,0.45)' : 'rgba(120,112,102,0.35)';
    g.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 40; i++) { // lichen / stains
    g.fillStyle = `rgba(${80 + R() * 40},${70 + R() * 30},${50 + R() * 20},0.12)`;
    g.beginPath(); g.arc(R() * S, R() * S, 10 + R() * 30, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function buildRocks(city, Q) {
  const r = city.rocks || [];
  const n = r.length / 6;
  const group = new THREE.Group(); group.name = 'pedras';
  if (!n) return group;
  const detail = Q === 'low' ? 0 : 1;
  const geos = [boulderGeo(1, detail), boulderGeo(2, detail), boulderGeo(3, detail)];
  const WL = city.meta.WL;
  const mat = new THREE.MeshStandardMaterial({ map: graniteTexture(), roughness: 0.82 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uWL = { value: WL };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWY;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWY = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWY;\nuniform float uWL;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n  float wet = 1.0 - smoothstep(uWL + 0.05, uWL + 0.6, vWY);\n  diffuseColor.rgb *= mix(1.0, 0.55, wet);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.25, wet);');
  };
  mat.customProgramCacheKey = () => 'rocks';
  // tiles of 400 m x 3 shapes
  const tiles = new Map();
  for (let i = 0; i < n; i++) {
    const x = r[i * 6], z = r[i * 6 + 1];
    const k = Math.floor(x / 400) + ',' + Math.floor(z / 400) + ',' + (i % 3);
    if (!tiles.has(k)) tiles.set(k, []);
    tiles.get(k).push(i);
  }
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  for (const [k, list] of tiles) {
    const im = new THREE.InstancedMesh(geos[+k.split(',')[2]], mat, list.length);
    list.forEach((i, j) => {
      const [x, z, rad, y, rot, tone] = r.slice(i * 6, i * 6 + 6);
      q.setFromAxisAngle(up, rot); v.set(x, y, z); s.set(rad, rad, rad);
      M.compose(v, q, s); im.setMatrixAt(j, M);
      col.setRGB(0.78 + tone * 0.3, 0.76 + tone * 0.28, 0.72 + tone * 0.25); im.setColorAt(j, col);
    });
    im.computeBoundingSphere();
    im.castShadow = Q !== 'low'; im.receiveShadow = true;
    group.add(im);
  }
  return group;
}
