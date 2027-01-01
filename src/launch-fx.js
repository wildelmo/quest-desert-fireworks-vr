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

// The exhaust, in three parts that share one noise texture. Straight under the
// bells it is a real round curtain, streaked and brightest along its edges, as
// in close-up photos of the big boosters. That thickens into the plume, one wide
// ribbon. A ribbon vanishes seen end-on, so from underneath a stack of discs
// takes over and keeps its depth.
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
      varying float vSide;
      void main() {
        vUv = vec2(uv.x * 2. - 1., 1. - uv.y);
        vec3 look = normalize(cameraPosition - uFrom - uAxis * uSize.y * 0.3);
        vSide = smoothstep(0.12, 0.5, length(cross(look, uAxis)));
        vec3 c = uFrom + uAxis * vUv.y * uSize.y;
        vec3 right = normalize(cross(uAxis, cameraPosition - c) + vec3(1e-4));
        gl_Position = projectionMatrix * viewMatrix * vec4(c + right * vUv.x * uSize.x * 0.5, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uPower;
      uniform vec2 uSize;
      varying vec2 vUv;
      varying float vSide;
      void main() {
        // antialiased edges can sample just outside 0..1, and sqrt would fail
        float x = vUv.x, t = clamp(vUv.y, 0., 1.), L = uSize.y / uSize.x;
        float n = texture2D(uNoise, vec2(x * 0.28 + 0.13, t * L * 0.3 - uTime * 1.35)).x;
        float m = texture2D(uNoise, vec2(x * 0.6 - 0.31, t * L * 0.62 - uTime * 2.3)).x;
        float burnout = smoothstep(0.57, 1., t);
        float w = (0.3 + 0.32 * sqrt(t)) * (1. - 0.62 * burnout);
        float edge = abs(x) + (n - 0.5) * (0.06 + 0.85 * t);
        float body = 1. - smoothstep(w * 0.55, w, edge);
        float core = (1. - smoothstep(w * 0.12, w * (0.95 - 0.55 * t), edge)) * (1. - smoothstep(0.3, 0.95, t + (m - 0.5) * 0.5));
        vec3 col = mix(vec3(1.5, 0.24, 0.03), vec3(2.3, 0.95, 0.22), clamp(body * (1.15 - t) + m * 0.35, 0., 1.)) * body * (0.3 + 1.05 * m);
        col += vec3(3.2, 2.7, 1.9) * core;
        col *= 1. - smoothstep(0.62, 1., t + (n - 0.5) * 0.45);
        col += vec3(0.42, 0.17, 0.05) * exp(-x * x * 6.) * (1. - t) * smoothstep(0., 0.14, t) * (1. - smoothstep(0.7, 1., abs(x)));
        // no hard lid: the plume gathers inside the curtain
        float down = t * uSize.y;
        col *= 0.12 * smoothstep(1., 9., down) + 0.88 * smoothstep(8., 40., down + (n - 0.5) * 16. - x * x * 16.);
        // Noise can push the local flame past the end of the ribbon.
        // Feather after tone mapping via additive source alpha, independent
        // of noise, so even a white-hot tongue dies before the mesh edge.
        float fade = (1. - smoothstep(.70, .995, t)) * (1. - smoothstep(.72, .99, abs(x)));
        gl_FragColor = vec4(col * uPower * vSide, fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.name = 'Engine flame';
  mesh.frustumCulled = false;
  mesh.renderOrder = 13;
  mesh.visible = false;
  mesh.add(curtainMesh(material.uniforms), discMesh(material.uniforms));
  return mesh;
}

function instanced(base, attributes, material, name, order) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.attributes.position = base.attributes.position;
  g.attributes.uv = base.attributes.uv;
  for (const [key, size, values] of attributes) g.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(values), size));
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

function curtainMesh({ uNoise, uTime, uPower }) {
  const material = new THREE.ShaderMaterial({
    uniforms: { uNoise, uTime, uPower, uBase: { value: new THREE.Matrix4() }, uRound: { value: 4.3 }, uLong: { value: 38 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform mat4 uBase;
      uniform float uRound, uLong;
      varying vec2 vUv;
      varying vec3 vNormal, vToEye;
      void main() {
        float t = 1. - uv.y, a = uv.x * 6.2831853;
        vUv = vec2(uv.x, t);
        vec3 out1 = vec3(cos(a), 0., sin(a));
        vec4 w = uBase * vec4(out1 * uRound * (1. + 0.55 * t * t) - vec3(0., 0.85 + t * uLong, 0.), 1.);
        vNormal = mat3(uBase) * out1;
        vToEye = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uPower;
      varying vec2 vUv;
      varying vec3 vNormal, vToEye;
      void main() {
        float t = vUv.y;
        // long streaks, one bundle per engine near the top
        float n = texture2D(uNoise, vec2(vUv.x * 3., t * 0.5 - uTime * 1.5)).x;
        float m = texture2D(uNoise, vec2(vUv.x * 6., t * 0.9 - uTime * 2.7)).x;
        float bundles = 0.72 + 0.28 * cos(vUv.x * 125.66) * exp(-t * 6.);
        float rim = 1. - abs(dot(normalize(vNormal), normalize(vToEye)));
        float gas = (0.13 + 0.7 * rim * rim * rim) * (0.1 + 1.15 * n * n + 0.6 * m * m) * bundles;
        vec3 col = mix(vec3(1.35, 0.92, 0.95), vec3(1.6, 0.62, 0.2), smoothstep(0.05, 0.55, t + (n - 0.5) * 0.3));
        col = (col + vec3(4.2, 3.6, 2.8) * exp(-t * 15.)) * gas;
        col *= smoothstep(0., 0.012, t) * (1. - smoothstep(0.35, 1., t + (m - 0.5) * 0.35));
        gl_FragColor = vec4(col * uPower * 0.72, 1. - smoothstep(.70, .995, t));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 32, 6, true), material);
  mesh.name = 'Exhaust curtain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 14;
  return mesh;
}

function discMesh(shared) {
  const { uNoise, uTime, uPower, uSize, uFrom, uAxis } = shared;
  const material = new THREE.ShaderMaterial({
    uniforms: { uNoise, uTime, uPower, uSize, uFrom, uAxis },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float slice;
      uniform vec2 uSize;
      uniform vec3 uFrom, uAxis;
      varying vec2 vUv;
      varying float vAt, vOn;
      void main() {
        vUv = uv * 2. - 1.;
        vAt = slice;
        vec3 look = normalize(cameraPosition - uFrom - uAxis * uSize.y * 0.3);
        vOn = 1. - smoothstep(0.25, 0.72, length(cross(look, uAxis)));
        vec3 a = normalize(cross(uAxis, vec3(0.31, 0.12, 0.94))), b = cross(uAxis, a);
        float r = uSize.x * (0.2 + 0.3 * sqrt(slice));
        vec3 p = uFrom + uAxis * uSize.y * slice * 0.8 + (a * vUv.x + b * vUv.y) * r;
        gl_Position = vOn < 0.01 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uPower;
      varying vec2 vUv;
      varying float vAt, vOn;
      void main() {
        float r = length(vUv);
        // the same gas, seen a moment later in each slice below
        float n = texture2D(uNoise, vUv * (0.34 - 0.1 * vAt) + vec2(vAt * 0.7, uTime * 0.35 - vAt * 1.9)).x;
        float m = texture2D(uNoise, vUv * 0.7 - vec2(uTime * 0.5, vAt * 2.3)).x;
        float body = 1. - smoothstep(0.25, 0.95, r + (n - 0.5) * 0.9);
        vec3 col = mix(vec3(1.2, 0.2, 0.03), vec3(1.7, 0.8, 0.25), clamp(m + 0.3 - r * 0.5, 0., 1.)) * body * (0.25 + m);
        col += vec3(1.5, 1.2, 0.85) * (1. - smoothstep(0., 0.5, r + (m - 0.5) * 0.4)) * (1. - vAt);
        // End-on slices use the same soft boundary at the rim and tail.
        float fade = (1. - smoothstep(.66, .99, r)) * (1. - smoothstep(.62, 1.12, vAt));
        gl_FragColor = vec4(col * uPower * vOn * (0.62 - 0.35 * vAt), fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return instanced(new THREE.PlaneGeometry(1, 1), [['slice', 1, [0.1, 0.24, 0.4, 0.58, 0.78, 1]]], material, 'Plume from below', 13);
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
