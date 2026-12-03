// Pós-processamento do Ultra: oclusão ambiente (sombra de contato nos cantos, debaixo dos beirais,
// entre as casas) com N8AO em meia resolução, brilho (bloom) dos postes, faróis e janelas à noite,
// e a saída com tone mapping. Desliga sozinho se o computador não der conta.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { N8AOPass } from 'n8ao';

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    const w = innerWidth, h = innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(renderer, rt);
    const ao = this.ao = new N8AOPass(scene, camera, w, h);
    ao.setQualityMode('Performance');
    Object.assign(ao.configuration, {
      aoRadius: 3.0, distanceFalloff: 1.0, intensity: 3.6, halfRes: true, gammaCorrection: false,
      screenSpaceRadius: false, depthAwareUpsampling: true, color: new THREE.Color(0.02, 0.02, 0.03),
    });
    ao.beautyRenderTarget.samples = 4; // keep the MSAA edges
    this.composer.addPass(ao);
    // a single NaN / infinite pixel (grazing normals, tiny triangles) would be smeared by the bloom
    // blur into a big black square: clean them before the bloom
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c = vec4(0.0, 0.0, 0.0, 1.0);
          gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), 1.0);
        }`,
    }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.55, 0.45, 1.05);
    this.bloom.enabled = false;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.enabled = true;
    this.slow = 0;
  }
  setSize(w, h, pr) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
  /** night 0..1 turns the bloom on; dt is used to detect a computer that can't keep up */
  render(dt, night) {
    this.bloom.enabled = night > 0.35;
    this.composer.render(dt);
    if (dt > 0.05) this.slow += dt; else this.slow = Math.max(0, this.slow - dt * 0.5);
    if (this.slow > 4 && this.onTooSlow) { this.slow = 0; this.onTooSlow(); }
  }
}
