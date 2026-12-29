// Exhaust, steam and fire. All the cloud is one instanced draw of a baked
// flipbook: red holds each puff lit from below by the engines, green lit by the
// night sky, blue the light that soaks through, alpha its density. The shader
// only mixes those by distance to the fire, so it never costs a scene light.
import * as THREE from 'three';

const N = 132;
const GRID = 8;
const FRAMES = GRID * GRID;
const _d = new THREE.Vector3();

export class CloudPool {
  constructor(shared) {
    this.live = [];
    this.free = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3() }));
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    this.where = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('where', this.where);
    g.setAttribute('look', this.look);
    g.instanceCount = 0;
    this.map = new THREE.TextureLoader().load('assets/launch/cloud.webp');
    this.map.generateMipmaps = false;
    this.map.minFilter = THREE.LinearFilter;
    this.map.premultiplyAlpha = false;
    this.map.flipY = false;
    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, uMap: { value: this.map }, uSky: { value: new THREE.Color(0.075, 0.085, 0.13) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 where, look; // center + size; frame, opacity, heat, mirror
        uniform vec4 uFire;
        uniform vec3 uSky, uPad;
        uniform float uFlood;
        uniform vec4 uLights[8];
        uniform vec3 uTints[8];
        varying vec4 vUv;
        varying vec3 vFire, vSky;
        varying float vMix, vAlpha, vHeat;
        void main() {
          // Turn toward the head's position, never its roll, so the
          // clouds hold still when you tilt your head.
          vec3 toEye = cameraPosition - where.xyz;
          float dist = length(toEye);
          toEye /= dist;
          vec3 right = normalize(cross(vec3(0., 1., 0.), toEye) + vec3(1e-4, 0., 0.));
          vec3 up = cross(toEye, right);
          vec3 w = where.xyz + (right * position.x + up * position.y) * where.w;
          float f = min(look.x, ${FRAMES - 1}.);
          float a = floor(f), b = min(a + 1., ${FRAMES - 1}.);
          vMix = f - a;
          vec2 q = vec2(look.w > 0. ? uv.x : 1. - uv.x, 1. - uv.y);
          vUv = vec4((q + vec2(mod(a, ${GRID}.), floor(a / ${GRID}.))) / ${GRID}.,
                     (q + vec2(mod(b, ${GRID}.), floor(b / ${GRID}.))) / ${GRID}.);
          vec3 l = uFire.xyz - w;
          float d2 = dot(l, l);
          // white-hot beside the engines, orange further out, then ember red
          float near = 1. / (1. + d2 * 0.0022), wide = 1. / (1. + d2 * 0.00016);
          vFire = uFire.w * (vec3(2.1, 1.25, 0.55) * near * near + vec3(0.95, 0.27, 0.05) * near + vec3(0.2, 0.05, 0.022) * wide);
          vSky = uSky + vec3(0.12, 0.135, 0.16) * uFlood * exp(-length(w - uPad) / 50.);
          for (int i = 0; i < 8; i++) {
            vec3 s = uLights[i].xyz - w;
            vSky += uTints[i] * (uLights[i].w / (900. + dot(s, s) * 1.1));
          }
          vHeat = look.z;
          // melt away rather than fill the view when walking through one
          vAlpha = look.y * smoothstep(0.25, 0.8, dist / where.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec4 vUv;
        varying vec3 vFire, vSky;
        varying float vMix, vAlpha, vHeat;
        void main() {
          vec4 t = mix(texture2D(uMap, vUv.xy), texture2D(uMap, vUv.zw), vMix);
          float alpha = t.a * vAlpha;
          if (alpha < 0.004) discard;
          vec3 col = vSky * (0.2 + t.g) + vFire * (t.r * t.r * 1.9 + t.b * 0.22);
          // burning fuel: white core, orange body, soot at the edges
          float burn = vHeat * (t.b * 0.9 + t.r * 0.7);
          col = mix(col, col * 0.3, min(1., vHeat * 1.4) * (1. - t.r));
          col += vec3(3.4, 1.05, 0.2) * burn + vec3(2.6, 2.2, 1.4) * burn * burn * burn;
          gl_FragColor = vec4(col, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'Launch clouds';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11; // after the sky dome, before nothing else that is large
    this.mesh.visible = false;
  }

  puff(x, y, z, vx, vy, vz, { size = 14, grow = 30, life = 20, drag = 0.35, rise = 0.6, alpha = 0.9, heat = 0, cool = 1, start = 0, floor = -1e4 } = {}) {
    let q = this.free.pop();
    if (!q) {
      // recycle whichever has faded the most
      let k = 0;
      for (let i = 1; i < this.live.length; i++)
        if (this.live[i].age / this.live[i].life > this.live[k].age / this.live[k].life) k = i;
      [q] = this.live.splice(k, 1);
    }
    q.p.set(x, y, z);
    q.v.set(vx, vy, vz);
    Object.assign(q, { size, grow, life, drag, rise, alpha, heat, cool, start, floor, age: 0, flip: Math.random() < 0.5 ? -1 : 1 });
    this.live.push(q);
  }

  clear() {
    this.free.push(...this.live);
    this.live.length = 0;
  }

  update(dt, eye, wind) {
    const { live } = this;
    for (let i = live.length - 1; i >= 0; i--) {
      const q = live[i];
      q.age += dt;
      if (q.age >= q.life) {
        this.free.push(q);
        live[i] = live[live.length - 1];
        live.pop();
        continue;
      }
      const k = Math.exp(-q.drag * dt);
      q.v.x = wind.x + (q.v.x - wind.x) * k;
      q.v.y = q.rise + (q.v.y - q.rise) * k;
      q.v.z = wind.z + (q.v.z - wind.z) * k;
      q.p.addScaledVector(q.v, dt);
      q.heat *= Math.exp(-q.cool * dt);
      const u = q.age / q.life;
      q.now = q.size + q.grow * (1 - Math.exp(-3.2 * u));
      if (q.p.y < q.floor + q.now * 0.24) q.p.y = q.floor + q.now * 0.24;
      q.depth = _d.copy(q.p).sub(eye).lengthSq();
    }
    live.sort((a, b) => b.depth - a.depth);
    for (let i = 0; i < live.length; i++) {
      const q = live[i], u = q.age / q.life;
      this.where.setXYZW(i, q.p.x, q.p.y, q.p.z, q.now);
      const fade = Math.min(1, q.age * 3) * Math.min(1, (1 - u) * 2.2);
      this.look.setXYZW(i, q.start + Math.pow(u, 0.7) * (FRAMES - 1 - q.start), q.alpha * fade, q.heat, q.flip);
    }
    this.mesh.geometry.instanceCount = live.length;
    this.mesh.visible = live.length > 0;
    for (const a of [this.where, this.look]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, live.length * 4);
      a.needsUpdate = true;
    }
  }
}

// A flame is a single ribbon that turns about its own axis toward the eye.
// Turbulence scrolls down two copies of a small repeating noise texture.
export function flameMesh() {
  const S = 128, data = new Uint8Array(S * S * 4);
  let seed = 9;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const field = new Float32Array(S * S);
  for (const [cells, amp] of [[8, 0.5], [16, 0.27], [32, 0.15], [64, 0.08]]) {
    const grid = Float32Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const gx = (x / S) * cells, gy = (y / S) * cells, ix = gx | 0, iy = gy | 0;
      const s = (t) => t * t * (3 - 2 * t), fx = s(gx - ix), fy = s(gy - iy);
      const at = (a, b) => grid[((iy + b) % cells) * cells + ((ix + a) % cells)];
      field[y * S + x] += amp * ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy);
    }
  }
  for (let i = 0; i < S * S; i++) data.fill(Math.min(255, Math.max(0, (field[i] - 0.18) * 400)), i * 4, i * 4 + 4);
  const noise = new THREE.DataTexture(data, S, S);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipMapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uNoise: { value: noise }, uTime: { value: 0 }, uPower: { value: 0 },
      uSize: { value: new THREE.Vector2(24, 60) }, uFrom: { value: new THREE.Vector3() },
      uAxis: { value: new THREE.Vector3(0, -1, 0) },
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform vec2 uSize;
      uniform vec3 uFrom, uAxis;
      varying vec2 vUv;
      void main() {
        vUv = vec2(uv.x * 2. - 1., 1. - uv.y);
        vec3 c = uFrom + uAxis * vUv.y * uSize.y;
        vec3 right = normalize(cross(uAxis, cameraPosition - c) + vec3(1e-4));
        gl_Position = projectionMatrix * viewMatrix * vec4(c + right * vUv.x * uSize.x * 0.5, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uPower;
      uniform vec2 uSize;
      varying vec2 vUv;
      void main() {
        // antialiased edges can sample just outside 0..1, and sqrt would fail
        float x = vUv.x, t = clamp(vUv.y, 0., 1.), L = uSize.y / uSize.x;
        float n = texture2D(uNoise, vec2(x * 0.28 + 0.13, t * L * 0.3 - uTime * 1.35)).x;
        float m = texture2D(uNoise, vec2(x * 0.6 - 0.31, t * L * 0.62 - uTime * 2.3)).x;
        float w = 0.3 + 0.32 * sqrt(t);
        float edge = abs(x) + (n - 0.5) * (0.06 + 0.85 * t);
        float body = 1. - smoothstep(w * 0.55, w, edge);
        float core = (1. - smoothstep(w * 0.12, w * (0.95 - 0.55 * t), edge)) * (1. - smoothstep(0.3, 0.95, t + (m - 0.5) * 0.5));
        vec3 col = mix(vec3(1.5, 0.24, 0.03), vec3(2.3, 0.95, 0.22), clamp(body * (1.15 - t) + m * 0.35, 0., 1.)) * body * (0.3 + 1.05 * m);
        col += vec3(3.2, 2.7, 1.9) * core;
        col *= 1. - smoothstep(0.62, 1., t + (n - 0.5) * 0.45);
        col += vec3(0.42, 0.17, 0.05) * exp(-x * x * 6.) * (1. - t) * smoothstep(0., 0.14, t) * (1. - smoothstep(0.7, 1., abs(x)));
        gl_FragColor = vec4(col * uPower, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.name = 'Engine flame';
  mesh.frustumCulled = false;
  mesh.renderOrder = 13;
  mesh.visible = false;
  return mesh;
}

// A glow that holds a minimum apparent size, so the engines stay a hard bright
// star from three kilometres up.
export function engineGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [0.07, 0.95], [0.16, 0.42], [0.36, 0.13], [0.68, 0.03], [1, 0]])
    grad.addColorStop(at, 'rgba(255,255,255,' + a + ')');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), color: 0xffc27a, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  }));
  sprite.name = 'Engine glow';
  sprite.renderOrder = 14;
  sprite.visible = false;
  return sprite;
}
