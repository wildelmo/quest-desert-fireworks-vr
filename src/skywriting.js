import * as THREE from 'three';
import { CELL } from './particles.js';
import { randRange } from './utils.js';

const RADIUS = 90;
const MAX_POINTS = 1536;
const STEP = 0.24;

// A single, reusable constellation for each drawing hand. The tip and guide
// are at the depth of the eventual stars, including in the two stereo views.
function makeGuide(fw) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(MAX_POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage)
  );
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ink: { value: new THREE.Color() },
      last: { value: 0 },
      clock: fw.pool.uniforms.uTime,
      viewportSize: fw.pool.uniforms.uRes,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float last, clock;
      uniform vec2 viewportSize;
      varying float head, strength;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * p;
        float i = float(gl_VertexID);
        head = step(last - 0.5, i);
        float beacon = step(0.9, fract(i * 0.107));
        strength = 0.34 + beacon * (0.7 + 0.4 * sin(i + clock * 5.));
        float scale = viewportSize.y * projectionMatrix[1][1] * 0.5 / max(1., -p.z);
        gl_PointSize = max(4., scale * (1.05 + 0.75 * beacon + 3.8 * head));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 ink;
      varying float head, strength;
      void main() {
        vec2 d = abs(gl_PointCoord * 2. - 1.);
        float r = dot(d,d);
        float star = exp(-18. * min(d.x,d.y) - 3.5 * max(d.x,d.y));
        vec3 light = ink * (exp2(-12.*r) + 0.16*exp2(-4.*r)) * strength;
        light += head * (ink * exp2(-5.*r) + vec3(1.,0.94,0.76)*(star + exp2(-36.*r)));
        gl_FragColor = vec4(light, 1.);
      }
    `,
  });
  const guide = new THREE.Points(geometry, material);
  guide.name = 'Skywriting';
  guide.frustumCulled = false;
  guide.renderOrder = 12;
  fw.scene.add(guide);
  return guide;
}

export class SkyPen {
  constructor(fw) {
    this.fw = fw;
    this.eye = new THREE.Vector3();
    this.tip = new THREE.Vector3();
    this.delta = new THREE.Vector3();
    this.active = false;
  }

  begin(eye, direction, effect) {
    if (direction.y < 0.055) return false;
    this.guide ??= makeGuide(this.fw);
    this.guide.visible = this.active = true;
    this.guide.material.uniforms.ink.value.setHex(effect.a);
    this.effect = effect;
    this.eye.copy(eye);
    this.step = STEP;
    this.count = 0;
    this.draw(direction);
    return true;
  }

  draw(direction) {
    if (!this.active) return;
    // Keep a fixed angular sampling interval. A slow hand shouldn't
    // overexpose the curve, and fast strokes must not leave gaps.
    const points = this.guide.geometry.attributes.position;
    const d = this.delta.copy(direction);
    d.y = Math.max(0.055, d.y);
    d.normalize().multiplyScalar(RADIUS).add(this.eye);
    if (this.count === 0) {
      this.tip.copy(d);
      this.tip.toArray(points.array, 0);
      this.count++;
    } else {
      d.sub(this.tip);
      let distance = d.length();
      if (distance < this.step) return;
      d.divideScalar(distance);
      while (distance >= this.step) {
        if (this.count === MAX_POINTS) {
          // Retain the full gesture if the player keeps drawing.
          for (let i = 1; i < MAX_POINTS / 2; ++i) points.copyAt(i, points, 2 * i + 1);
          this.count /= 2;
          this.step *= 2;
          continue;
        }
        this.tip.addScaledVector(d, this.step).toArray(points.array, 3 * this.count++);
        distance -= this.step;
      }
    }
    points.needsUpdate = true;
    this.guide.geometry.setDrawRange(0, this.count);
    this.guide.material.uniforms.last.value = this.count - 1;
  }

  cancel() {
    this.active = false;
    if (this.guide) this.guide.visible = false;
  }

  finish(director) {
    if (!this.active) return false;
    this.cancel();
    // Ignore a grip click or hand tremor. Copy only the drawn part of
    // the buffer so a loop can replay it as the next stroke is drawn.
    if ((this.count - 1) * this.step < 2.2) return false;
    const points = this.guide.geometry.attributes.position.array.slice(0, this.count * 3);
    const bounds = new THREE.Box3().setFromArray(points);
    const center = bounds.getCenter(new THREE.Vector3());
    if (bounds.min.distanceTo(bounds.max) < 1.7) return false;
    return director.launch(this.eye, null, this, false, { points, center, effect: this.effect });
  }
}

// Tracer heads race from the shell to points on the drawing. Solve for
// their velocities with the same linear drag and gravity as the GPU.
// Each star relights in place, then sheds a slow curtain of embers.
export function writeBurst(pool, origin, time, { points, effect, small }) {
  const last = points.length / 3 - 1;
  const count = Math.min(last + 1, small ? 300 : 620);
  const stride = small ? 4 : 7;
  const tracerStride = Math.max(1, Math.ceil(count / (small ? 42 : 100)));
  const a = new THREE.Color(effect.a),
    b = new THREE.Color(effect.b);
  const c = new THREE.Color(),
    p = new THREE.Vector3(),
    v = new THREE.Vector3();
  const drag = 1.45,
    gravity = 0.24;
  let index = 0;
  let arrival;
  pool.spawn(count * stride, (i) => {
    const j = index % stride;
    const n = Math.floor(index++ / stride);
    if (!j) {
      const t = n / (count - 1);
      p.fromArray(points, Math.round(t * last) * 3);
      c.copy(a).lerp(b, 0.5 - 0.5 * Math.cos(t * Math.PI * 2));
      const flight = 0.58 + 0.44 * t;
      arrival = time + flight;
      const k = (1 - Math.exp(-drag * flight)) / drag;
      v.subVectors(p, origin);
      v.y += (9.81 * gravity * (flight - k)) / drag;
      v.divideScalar(k);
      if (n % tracerStride === 0) {
        pool.trails.add(origin, v.x, v.y, v.z, time, flight * 1.16, a, c, 0.32, 0.95, drag, gravity, 0);
      }
      pool.set(
        i, origin.x, origin.y, origin.z,
        v.x, v.y, v.z,
        c.r * 3, c.g * 3, c.b * 3,
        time, flight * 1.08, 0.28,
        gravity, drag, 0, CELL.GLOW, 0.05
      );
    } else if (j === 1) {
      // Keep the contour readable while the loose stars drift away.
      pool.set(
        i, p.x, p.y, p.z,
        0, 0.22, 0,
        c.r * 5, c.g * 5, c.b * 5,
        arrival, randRange(2.7, 3.55), 0.64,
        0.052, 0.52, 0, CELL.GLOW, 0
      );
    } else if (j === 2) {
      pool.set(
        i, p.x, p.y, p.z,
        0, 0, 0,
        c.r * 0.28, c.g * 0.28, c.b * 0.28,
        arrival, 2.7, 3.3,
        0.035, 0.45, 0, CELL.GLOW, 0
      );
    } else {
      const flare = j === 3;
      const ink = flare ? b : c;
      const speed = flare ? 1.7 : randRange(1.1, 4.9);
      pool.set(
        i, p.x, p.y, p.z,
        randRange(-speed, speed), randRange(-speed, speed), randRange(-speed, speed),
        ink.r * 4, ink.g * 4, ink.b * 4,
        arrival + randRange(0.04, 0.6), randRange(1.65, 3.4), flare ? randRange(0.6, 1.8) : 0.32,
        randRange(0.28, 0.62), 0.82, randRange(10, 23), flare ? CELL.STAR4 : CELL.GLOW, flare ? 0 : 0.14
      );
    }
  });
}
