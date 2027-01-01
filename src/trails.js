// A burning star leaves a continuous, finite stretch of its ballistic path
// behind it. Build that sweep in the vertex shader, separately for each eye.
// One shared strip, no history textures or frame-dependent accumulation.
import * as THREE from 'three';
import { sparkLife } from './echo-shore.js';

const VERT = /* glsl */ `
  attribute vec4 origin;   // xyz, birth
  attribute vec4 motion;   // velocity, lifetime
  attribute vec4 tint;     // linear RGB, trail duration
  attribute vec4 accent;   // linear RGB, brightness
  attribute vec4 physics;  // drag, gravity, seed, ground height
  uniform float uTime;
  uniform vec2 uRes;
  varying vec3 vLight;
  varying vec3 vCoord;

  void main() {
    float age = uTime - origin.w;
    float life = motion.w;
    if (age < 0.0 || age >= life) {
      gl_Position = vec4(0.,0.,2.,1.);
      return;
    }
    float seed = physics.z;
    float drag = max(physics.x, 0.0001);
    float g = 9.81 * physics.y;
    float lengthT = min(age, tint.w);
    float t = age - (1.0 - position.x) * lengthT;
    float e = exp(-drag * t);
    float k = (1.0 - e) / drag;
    vec3 p = origin.xyz + motion.xyz * k;
    p.y -= g * (t - k) / drag;
    vec3 v = motion.xyz * e;
    v.y -= g * k;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(p, 1.);
    vec4 dv = projectionMatrix * modelViewMatrix * vec4(v, 0.);
    vec2 tangent = (dv.xy * clip.w - clip.xy * dv.w) * uRes;
    vec2 normal = vec2(-tangent.y, tangent.x) * inversesqrt(max(dot(tangent, tangent), 1e-6));

    // The light has an angular footprint even when its physical width
    // falls below a pixel. Keep a narrow core inside a wider halo.
    float scale = uRes.y * projectionMatrix[1][1] * 0.5 / max(1., clip.w);
    float width = clamp(0.55 * scale + uRes.y * 0.0018, 2.6, 14.0);
    clip.xy += normal * position.y * width * (2.0 / uRes) * clip.w;
    gl_Position = clip;
    float n = age / life;
    float heat = smoothstep(0., 0.16, age) * (1. - smoothstep(0.42 + seed*0.18, 0.8 + seed*0.2, n));
    float fade = smoothstep(0., 0.12, position.x) * mix(0.12, 1., position.x);
    fade *= smoothstep(0., 0.7, p.y - physics.w);
    float change = smoothstep(0.34, 1.0, position.x) * smoothstep(0.08, 0.36, n);
    vLight = mix(tint.rgb, accent.rgb, change) * (accent.w * heat * fade);
    vCoord = vec3(position.y, t * (18. + seed * 13.) + seed * 117., age * 6. + seed * 37.);
  }
`;

const FRAG = /* glsl */ `
  varying vec3 vLight;
  varying vec3 vCoord;

  void main() {
    float x = abs(vCoord.x);
    float core = exp2(-136. * x*x);
    float halo = exp2(-6.5 * x*x);
    // Pinpricks of hotter material persist in the wake. Filter the high
    // frequency component as the projected trail shrinks into the distance.
    float contrast = 1. - smoothstep(0.3, 2., fwidth(vCoord.y));
    float sparkle = 0.5 + 0.5 * sin(vCoord.y * 4.9 + sin(vCoord.y * 7.1) + vCoord.z);
    float power = mix(1., 0.64 + 1.55 * sparkle * sparkle * sparkle, contrast);
    vec3 light = vLight * (core * power + 0.145 * halo);
    gl_FragColor = vec4(light, 1.);
  }
`;

const STEPS = 12;
const STRIDE = 20;

export class TrailPool {
  constructor(uniforms, capacity = 3072) {
    this.capacity = capacity;
    this.cursor = 0;
    this.writes = 0;
    this.ends = new Float64Array(capacity);
    const geometry = new THREE.InstancedBufferGeometry();
    const vertices = [],
      indices = [];
    for (let i = 0; i <= STEPS; ++i) {
      vertices.push(i / STEPS, -1, 0, i / STEPS, 1, 0);
      if (i === STEPS) break;
      const j = 2 * i;
      indices.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
    this.data.setUsage(THREE.DynamicDrawUsage);
    ['origin', 'motion', 'tint', 'accent', 'physics'].forEach((key, i) => {
      geometry.setAttribute(key, new THREE.InterleavedBufferAttribute(this.data, 4, 4 * i));
    });
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: uniforms.uTime, uRes: uniforms.uRes },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  add(pos, vx, vy, vz, birth, life, color, tip, seconds, power, drag, gravity, ground) {
    life = sparkLife(pos.x, pos.y, pos.z, vx, vy, vz, life, gravity, drag);
    const i = this.cursor;
    const seed = Math.random();
    this.data.array.set(
      [
        pos.x,
        pos.y,
        pos.z,
        birth,
        vx,
        vy,
        vz,
        life,
        color.r,
        color.g,
        color.b,
        seconds * (0.78 + seed * 0.38),
        tip.r,
        tip.g,
        tip.b,
        power * (0.65 + seed * 0.65),
        drag,
        gravity,
        seed,
        ground,
      ],
      i * STRIDE
    );
    this.ends[i] = birth + life;
    this.cursor = (i + 1) % this.capacity;
    this.writes++;
  }

  clear() {
    this.cursor = this.writes = 0;
    this.ends.fill(0);
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  update(time) {
    const geo = this.mesh.geometry;
    if (this.writes) {
      const n = Math.min(this.writes, this.capacity);
      const start = (this.cursor - n + this.capacity) % this.capacity;
      const first = Math.min(n, this.capacity - start);
      this.data.clearUpdateRanges();
      this.data.addUpdateRange(start * STRIDE, first * STRIDE);
      if (first < n) this.data.addUpdateRange(0, (n - first) * STRIDE);
      this.data.needsUpdate = true;
      geo.instanceCount = Math.max(geo.instanceCount, start + first);
      this.writes = 0;
    }
    while (geo.instanceCount && this.ends[geo.instanceCount - 1] <= time) geo.instanceCount--;
    this.mesh.visible = geo.instanceCount > 0;
    if (!this.mesh.visible) this.cursor = 0;
  }
}
