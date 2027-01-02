// Two toys on one launcher. Local forward is -Z, just like a controller.
// Neither the stunt pilot nor the magnetic catch moves the player's view.
import * as T from 'three';
import { flyerGrip } from './grips.js';
import { jetHome, propKit } from './camp.js';
import { sparkLife, traceArch } from './echo-shore.js';
import { terrainHeight } from './terrain.js';
import { LAKE_Y, onLake } from './playa.js';
import { clamp, smoothstep } from './utils.js';

const tau = Math.PI * 2,
  chrome = 0xe2eaf6,
  paint = 0xff4315,
  navy = 0x102144;
const up = new T.Vector3(0, 1, 0),
  forward = new T.Vector3(0, 0, -1);
const temp = new T.Vector3(),
  last = new T.Vector3();

// Staggered pairs on the climb and across the crown of the loop.
// Time from release, outward speed, lift. Faster outer arcs leave first.
const flares = [
  [1.14, 7.6, 2.2],
  [1.28, 5.1, 3.1],
  [1.42, 2.8, 3.8],
  [3.09, 12.2, 2.4],
  [3.2, 10.2, 3.6],
  [3.31, 8, 4.5],
  [3.42, 5.6, 5.2],
  [3.53, 3.2, 5.6],
];
const orange = new T.Color(0xff6617),
  ivory = new T.Color(0xffefba);

// Strips of horizon, bright sky and amber sand in the polished skin.
// Nav lights, hot nozzles, canopy and paint are part of the same mesh.
function enamel() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { motor: { value: 0 } },
    vertexShader: `
      attribute vec3 tint;
      attribute float finish;
      varying vec3 albedo, N, V;
      varying float coat;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        N=mat3(modelMatrix)*normal;
        V=cameraPosition-p.xyz;
        albedo=tint;
        coat=finish;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      uniform float motor;
      varying vec3 albedo, N, V;
      varying float coat;
      void main(){
        vec3 n=normalize(N), eye=normalize(V);
        vec3 r=reflect(-eye,n);
        float rim=pow(max(0.,1.-abs(dot(eye,n))),3.);
        float band=exp(-abs(r.y-.09)*13.)+.44*exp(-abs(r.y+.32)*21.);
        vec3 desert=mix(vec3(.35,.155,.083),vec3(.33,.51,.84),smoothstep(-.12,.15,r.y));
        vec3 sky=desert*(.18+abs(r.y)) + vec3(1.,.89,.69)*band + .36*rim;
        vec3 color=albedo*(.45+.19*n.y)+.08*sky;
        if(coat>.5) color=albedo*sky + .12*rim;
        if(coat>1.5) color=albedo*(1.4+motor*3.);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function dart() {
  const k = propKit();
  // Turn the fuselage and its tapered nose on the long axis.
  const body = [
    [0.002, -0.301],
    [0.024, -0.223],
    [0.039, -0.149],
    [0.046, -0.054],
    [0.042, 0.094],
    [0.031, 0.219],
    [0.032, 0.238],
  ];
  for (let i = 1; i < body.length; i++) {
    const [r, z] = body[i - 1],
      [rr, zz] = body[i];
    k.add(
      new T.CylinderGeometry(rr, r, zz - z, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, (z + zz) / 2),
      i === 1 || i === 5 ? paint : chrome,
      null,
      i === 1 || i === 5 ? 0 : 1,
    );
  }
  for (const [r, z, c] of [
    [0.032, 0.238, navy],
    [0.023, 0.239, 0xff7424],
    [0.013, 0.24, 0x99faff],
  ])
    k.add(new T.CircleGeometry(r, 14).translate(0, 0, z), c, null, c === navy ? 0 : 2);
  k.add(new T.SphereGeometry(1, 14, 8).scale(0.033, 0.04, 0.091).translate(0, 0.035, -0.076), 0x386692, null, 1);
  k.add(new T.TorusGeometry(0.032, 0.003, 4, 14).scale(1, 1.17, 1).translate(0, 0.036, -0.065), chrome, null, 1);

  // Thin pinching rail beneath the fuselage, between the air intakes.
  k.box(0, -0.048, 0, 0.022, 0.034, 0.084, navy);
  k.box(0, -0.061, 0, 0.023, 0.006, 0.071, paint);
  // Airfoil sections. Chord and thickness diminish at each swept tip.
  for (const side of [-1, 1]) {
    const wing = (u, v, tail) => {
      const a = v * tau,
        scale = tail ? 0.51 : 1;
      return [
        side * (0.021 + 0.23 * u * scale),
        (tail ? 0.012 : 0) + 0.018 * u + 0.012 * scale * Math.sin(a) * (1 - 0.66 * u),
        (tail ? 0.167 : 0.018) + scale * (0.124 * u + Math.cos(a) * (0.105 - 0.078 * u)),
      ];
    };
    for (const [l, h, c] of [
      [0, 0.48, chrome],
      [0.48, 0.61, navy],
      [0.61, 0.7, chrome],
      [0.7, 0.94, paint],
      [0.94, 1, navy],
    ])
      k.surface(1, 8, (u, v) => wing(l + (h - l) * u, v, false), c, null, c === chrome ? 1 : 0);
    k.surface(2, 8, (u, v) => wing(u, v, true), paint);
    k.add(
      new T.SphereGeometry(0.011, 6, 4).scale(1, 1, 3).translate(side * 0.251, 0.018, 0.14),
      side > 0 ? 0x14ffab : 0xff2010,
      null,
      2,
    );
    k.add(
      new T.CylinderGeometry(0.013, 0.019, 0.112, 10).rotateX(Math.PI / 2).translate(side * 0.061, -0.002, 0.004),
      navy,
      null,
      1,
    );
  }
  k.surface(
    2,
    8,
    (u, v) => [
      0.009 * Math.sin(v * tau),
      0.018 + u * 0.12,
      0.131 + 0.076 * u + (0.068 - 0.045 * u) * Math.cos(tau * v),
    ],
    paint,
  );
  k.bar([0, 0.135, 0.181], [0, 0.135, 0.23], 0.006, chrome, 1);
  return k.batch('Sunbird', enamel());
}

function crescent() {
  const k = propKit();
  // Cambered, rounded blades. Match the two root sections at the elbow.
  for (const side of [-1, 1]) {
    function blade(u, v) {
      const a = v * tau,
        r = 0.053 - 0.022 * u;
      return [
        side * 0.263 * u,
        0.016 * Math.sin(a) * (1 - 0.48 * u),
        -0.082 + 0.208 * u * u * (2 - u) + r * Math.cos(a),
      ];
    }
    for (const [l, h, c, coat] of [
      [0, 0.51, chrome, 1],
      [0.51, 0.57, navy, 0],
      [0.57, 0.71, chrome, 1],
      [0.71, 0.76, 0x21cfff, 2],
      [0.76, 0.88, navy, 0],
      [0.88, 0.94, paint, 0],
      [0.94, 1, chrome, 1],
    ]) {
      k.surface(Math.ceil((h - l) * 12), 12, (u, v) => blade(l + (h - l) * u, v), c, null, coat);
    }
    k.add(
      new T.SphereGeometry(1, 8, 6).scale(0.012, 0.008, 0.031).translate(side * 0.263, 0, 0.126),
      chrome,
      null,
      1,
    );
    k.add(
      new T.CylinderGeometry(0.012, 0.017, 0.076, 10).rotateX(Math.PI / 2).translate(side * 0.213, -0.006, 0.084),
      navy,
      null,
      1,
    );
    k.add(new T.SphereGeometry(0.011, 8, 4).translate(side * 0.213, -0.006, 0.124), 0x55eaff, null, 2);
  }
  k.add(new T.CylinderGeometry(0.031, 0.031, 0.035, 16).translate(0, 0, -0.079), navy);
  k.add(
    new T.TorusGeometry(0.019, 0.004, 5, 16).rotateX(Math.PI / 2).translate(0, 0.018, -0.079),
    0xff9223,
    null,
    2,
  );
  return k.batch('Crescent', enamel());
}

// A fixed strip per wingtip. Sample by flight time, independent of headset
// refresh. Project width from the individual eye instead of using a flat line.
function ribbons(scene, isBoom) {
  const count = isBoom ? 52 : 116,
    step = isBoom ? 1 / 90 : 1 / 48;
  const geometry = new T.BufferGeometry(),
    indices = [];
  const xyz = new Float32Array((count + 1) * 4 * 3),
    coords = [];
  const a = new T.BufferAttribute(xyz.subarray(0, -12), 3).setUsage(T.DynamicDrawUsage);
  const prior = new T.BufferAttribute(xyz.subarray(12), 3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('prior', prior);
  geometry.setAttribute('position', a);
  for (let i = 0; i < count; i++)
    for (let wing = 0; wing < 2; wing++) {
      const n = i * 4 + wing * 2;
      coords.push(-1, i / count, wing, 1, i / count, wing);
      if (i > 0) indices.push(n - 4, n - 3, n, n, n - 3, n + 1);
    }
  geometry.setIndex(indices);
  geometry.setAttribute('track', new T.Float32BufferAttribute(coords, 3));
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: T.AdditiveBlending,
    uniforms: { fade: { value: 1 } },
    vertexShader: `
      attribute vec3 track;
      attribute vec3 prior;
      varying vec3 st;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec4 q=modelViewMatrix*vec4(prior,1.);
        vec2 tangent=p.xy*q.z-q.xy*p.z;
        vec2 width=vec2(-tangent.y,tangent.x)*inversesqrt(max(.000001,dot(tangent,tangent)));
        p.xy+=track.x*width*(.018+.0036*abs(p.z))*(1.+.35*track.y);
        gl_Position=projectionMatrix*p;
        st=track;
      }`,
    fragmentShader: `
      varying vec3 st;
      uniform float fade;
      void main(){
        vec3 c=mix(vec3(1.,.41,.085),vec3(.18,.77,1.),st.z);
        float core=1.-abs(st.x);
        gl_FragColor=vec4(c+.38*core*core,core*(1.-st.y)*(1.-st.y)*fade);
      }`,
  });
  const mesh = new T.Mesh(geometry, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  let size = 0,
    sampled = 0;
  return {
    step,
    clear() {
      size = sampled = 0;
      mesh.visible = false;
    },
    fade(v) {
      mat.uniforms.fade.value = v;
      mesh.visible = v > 0 && size > 1;
    },
    sample(t, root) {
      if (t + 0.00001 >= sampled) {
        sampled += step;
        size = Math.min(count, size + 1);
        xyz.copyWithin(12, 0, (size - 1) * 12);
      }
      for (let i = 0; i < 2; i++) {
        temp
          .set((i ? 1 : -1) * (isBoom ? 0.213 : 0.249), 0, isBoom ? 0.124 : 0.14)
          .applyQuaternion(root.quaternion)
          .add(root.position);
        temp.toArray(xyz, 6 * i);
        temp.toArray(xyz, 6 * i + 3);
      }
      geometry.setDrawRange(0, Math.max(0, (size - 1) * 12));
      a.needsUpdate = prior.needsUpdate = true;
      this.fade(1);
    },
  };
}

// Keep all forces in world coordinates. Only the initial toss depends on
// controller motion. A seated launch substitutes a velocity on the same ray.
export class Flyer {
  constructor(scene, pool, audio, camp, boom = false) {
    this.scene = scene;
    this.audio = audio;
    this.pool = pool;
    this.camp = camp;
    this.boom = boom;
    this.flyer = true;
    this.root = boom ? crescent() : dart();
    this.design = { name: this.root.name };
    this.grabY = this.grabTop = 0;
    // Local segments for the wings and fuselage. Both reach and ray
    // selection use these so the tip works in either interaction mode.
    this.spans = [-1, 1].map(
      (side) =>
        new T.Line3(new T.Vector3(0, 0, boom ? -0.064 : 0), new T.Vector3(side * 0.245, 0, boom ? 0.11 : 0.135)),
    );
    if (!boom) this.spans.push(new T.Line3(new T.Vector3(0, 0, -0.27), new T.Vector3(0, 0, 0.21)));
    this.pickRadius = 0.12;
    this.type = { kind: 'flyer', bodyR: 0.15 };
    this.home = jetHome.clone();
    if (boom) this.home.add(new T.Vector3(0.0, -0.535, 0.166).applyAxisAngle(up, -0.95));
    this.wake = ribbons(scene, boom);
    this.vel = new T.Vector3();
    this.dest = new T.Vector3();
    this.landing = new T.Quaternion();
    this.releasePose = new T.Quaternion();
    this.right = new T.Vector3();
    this.throws = 0;
    this.catches = 0;
    this.reset();
  }
  reset() {
    if (this.holder?.held === this) this.holder.held = null;
    this.holder = this.owner = null;
    this.sound?.stop(0.12);
    this.sound = null;
    this.state = 'idle';
    const root = this.root;
    if (root.parent !== this.scene) this.scene.add(root);
    root.position.copy(this.home);
    root.rotation.set(this.boom ? Math.PI / 2 : 0.18, this.boom ? -0.95 : 1.17, this.boom ? 0 : 0.34, 'YXZ');
    root.visible = true;
    root.material.uniforms.motor.value = 0;
    this.wake.clear();
    this.age = this.spool = this.hover = 0;
    this.returning = false;
  }
  grab(holder, handedness) {
    this.state = 'held';
    holder.add(this.root);
    flyerGrip(this.boom, handedness, this.root.position, this.root.quaternion);
    this.root.material.uniforms.motor.value = 0;
    this.wake.clear();
    this.sound?.stop(0.12);
    this.sound = null;
  }
  release(owner, velocity) {
    this.age = this.hover = this.spool = this.spark = this.spin = 0;
    this.owner = owner;
    this.nextFlare = 0;
    this.returning = false;
    this.vel.copy(velocity ?? temp.set(0, 0, 0));
    const h = Math.hypot(this.vel.x, this.vel.z);
    if (h < 0.48 && this.vel.y < 0.8) {
      this.state = 'drop';
      return;
    }
    this.state = 'air';
    this.throws++;
    if (h < 0.08) {
      temp.copy(forward).applyQuaternion(this.root.quaternion);
      this.yaw = Math.atan2(-temp.x, -temp.z);
    } else this.yaw = Math.atan2(-this.vel.x, -this.vel.z);
    this.bank = owner?.handedness === 'left' ? -1 : 1;
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).multiplyScalar(this.bank);
    this.speed = clamp(this.vel.length(), 2.4, 13);
    this.pitch = clamp(Math.atan2(this.vel.y, h), this.boom ? -0.17 : -0.12, 0.92);
    this.releasePose.copy(this.root.quaternion);
    this.audio.play('swing', this.root.position, { gain: 0.38, rate: 1.28, refDistance: 1.8 });
    owner?.pulse?.(0.26, 42, 1);
  }
  retire(time, hit = false) {
    const p = this.root.position;
    if (hit) this.audio.play('knock', p, { gain: 0.44, rate: 0.77, refDistance: 3 });
    if (this.state === 'air') {
      const n = hit ? 14 : 84,
        r = hit ? 1.8 : 5;
      let k = 0;
      this.pool.spawn(n, (i) => {
        const a = (tau * k++) / n;
        this.pool.set(
          i,
          p.x,
          p.y,
          p.z,
          Math.cos(a) * r,
          Math.sin(a) * r,
          (Math.random() - 0.5) * r,
          1.4,
          0.65,
          0.12,
          time,
          0.68,
          hit ? 0.063 : 0.42,
          0.66,
          0.45,
          9,
        );
      });
    }
    this.sound?.stop(0.22);
    this.sound = null;
    this.state = 'refill';
    this.age = 0;
    this.root.visible = false;
  }
  ignite() {
    this.sound = this.audio.play('microjet', this.root.position, {
      gain: 0.04,
      rate: 0.6,
      refDistance: 8,
      loop: true,
      send: 0.09,
      hrtf: true,
    });
    this.audio.play('whoosh', this.root.position, { gain: 0.19, rate: 1.55, refDistance: 3.5 });
  }
  flarePair(time) {
    const [age, spread, lift] = flares[this.nextFlare++];
    const crest = age > 3;
    if (age === flares[0][0] || age === flares[3][0])
      this.audio.play('shot', this.root.position, { gain: 0.25, refDistance: 6, rate: crest ? 1.24 : 1.62 });

    const drag = 0.62,
      gravity = 0.78;
    for (let side = -1; side <= 1; side += 2) {
      const p = temp
        .set(side * this.bank * 0.185, 0, 0.115)
        .applyQuaternion(this.root.quaternion)
        .add(this.root.position);
      // Fan across the player's view even when the jet is inverted.
      const vx = this.vel.x * 0.34 + side * this.right.x * spread;
      const vy = this.vel.y * 0.22 + lift;
      const vz = this.vel.z * 0.34 + side * this.right.z * spread;
      const life = sparkLife(p.x, p.y, p.z, vx, vy, vz, crest ? 2.55 : 1.68, gravity, drag);
      if (life <= 0) continue;
      this.pool.trails.add(p, vx, vy, vz, time, life, orange, ivory, crest ? 1.48 : 1.02, 2.2, drag, gravity, 0);

      // Leave intermittent embers on the exact same ballistic arc as
      // the GPU strip. No per-frame emitters or moving lights.
      let n = 0;
      this.pool.spawn(19, (i) => {
        const t = (life * n++) / 20;
        if (!t) {
          this.pool.set(
            i,
            p.x,
            p.y,
            p.z,
            vx,
            vy,
            vz,
            3,
            2.25,
            1.35,
            time,
            life,
            crest ? 0.57 : 0.38,
            gravity,
            drag,
            0,
          );
          return;
        }
        const k = -Math.expm1(-drag * t) / drag;
        const y = p.y + vy * k - (9.81 * gravity * (t - k)) / drag;
        this.pool.set(
          i,
          p.x + vx * k,
          y,
          p.z + vz * k,
          (Math.random() - 0.5) * 1.3,
          0.18,
          (Math.random() - 0.5) * 1.3,
          2,
          0.72,
          0.16,
          time + t,
          0.36 + Math.random() * 0.38,
          y < 0.1 ? 0 : crest ? 0.16 : 0.11,
          0.31,
          1.5,
          11,
        );
      });
    }
  }
  jetStep(dt) {
    const t = this.age;
    // Roll into an inclined loop. Positive pitch rotates local -Z upward.
    const turn = clamp((t - 2.14) / 2.35, 0, 1);
    // Turn across the throw before pitching up so the loop reads from camp.
    const across = smoothstep(1.31, 2.14, t) - smoothstep(4.49, 5.54, t);
    const roll = this.bank * (0.24 * across - 0.97 * Math.sin(Math.PI * across));
    const pitch =
      this.pitch * (1 - smoothstep(0.12, 0.78, t)) +
      0.23 * (smoothstep(0.15, 0.8, t) - smoothstep(1.3, 1.96, t)) +
      turn * tau +
      0.57 * smoothstep(4.49, 5.3, t);
    const q = this.root.quaternion.setFromAxisAngle(up, this.yaw - this.bank * 1.32 * across);
    this.root.rotateZ(roll);
    this.root.rotateX(pitch);
    this.root.rotateZ(this.bank * tau * smoothstep(5.06, 5.96, t));
    this.vel
      .copy(forward)
      .applyQuaternion(q)
      .multiplyScalar(
        this.speed + (12 - 0.24 * this.speed) * smoothstep(0.22, 1.48, t) + 14 * smoothstep(4.64, 6, t),
      );
    this.root.position.addScaledVector(this.vel, dt);
  }
  boomerangStep(dt, ix) {
    const p = this.root.position,
      t = this.age;
    let braking = 0,
      catchBlend = 0;
    if (!this.returning) {
      const drive = smoothstep(0.61, 1.27, t);
      const pitch = this.pitch * (1 - smoothstep(0.08, 0.78, t)) + 0.21 * drive;
      const power = this.speed + (17 + 0.12 * this.speed) * drive;
      this.vel
        .set(0, Math.sin(pitch), -Math.cos(pitch))
        .applyAxisAngle(up, this.yaw)
        .multiplyScalar(power)
        .addScaledVector(this.right, -4.6 * drive * Math.sin(t * 1.46));
      p.addScaledVector(this.vel, dt);
      if (t >= 2.68) this.returning = true;
    } else {
      // Reacquire every frame. A raised empty palm wins over the waiting
      // position by the shoulder. Never steal a hand from another action.
      const hand = ix.catchTarget(this.owner, this.dest, this.landing);
      temp.subVectors(this.dest, p);
      const d = temp.length();
      if (hand) catchBlend = 1 - smoothstep(0.13, 1.72, d);
      if (hand && d < 0.105) {
        ix.catchFlyer(this, hand);
        this.catches++;
        return;
      }
      if (!hand && d < 1.0) this.hover += dt;
      const speed = Math.min(26, 2.95 * d + 1.15);
      temp
        .normalize()
        .addScaledVector(this.right, 0.44 * smoothstep(4, 25, d))
        .normalize();
      this.vel.lerp(temp.multiplyScalar(speed), 1 - Math.exp(-dt * (d < 3 ? 17 : 6)));
      p.addScaledVector(this.vel, dt);
      braking = 1 - smoothstep(0.31, 3.6, d);
      this.spool *= 1 - braking;
    }
    this.spin += this.bank * dt * (11 + 17 * this.spool) * (1 - 0.96 * braking);
    this.root.rotation.set(
      0.26 * Math.sin(t * 6),
      this.yaw,
      this.bank * (0.48 + 0.37 * Math.sin(t * 4.6)) * (1 - braking),
      'YXZ',
    );
    this.root.rotateY(this.spin);
    if (catchBlend > 0) this.root.quaternion.slerp(this.landing, catchBlend);
  }
  update(dt, time, ix) {
    if (this.state === 'idle' || this.state === 'held') return;
    if (this.state === 'refill') {
      this.age += dt;
      this.wake.fade(1 - smoothstep(0, 0.7, this.age));
      if (this.age > 0.89) this.reset();
      return;
    }
    const p = this.root.position,
      ignition = this.boom ? 0.61 : 0.23;
    // A fast wing can't tunnel through the arch at low frame rates.
    const count = Math.max(1, Math.ceil(dt / this.wake.step)),
      h = dt / count;
    for (let j = 0; j < count; j++) {
      last.copy(p);
      this.age += h;
      if (this.state === 'drop') {
        this.vel.y -= 9.81 * h;
        p.addScaledVector(this.vel, h);
        this.root.rotateZ(h * 2);
        if (this.age > 0.68 || p.y < terrainHeight(p.x, p.z) + 0.08) return this.retire(time, true);
        continue;
      }
      if (this.age - h < ignition && this.age >= ignition) this.ignite();
      this.spool = smoothstep(ignition, ignition + 0.23, this.age);
      if (this.boom) this.boomerangStep(h, ix);
      else this.jetStep(h);
      if (this.state !== 'air') return;
      if (this.age < 0.14) this.root.quaternion.slerp(this.releasePose, 1 - smoothstep(0, 0.14, this.age));
      const stone = traceArch(last, p);
      const floor = (onLake(p.x, p.z) ? LAKE_Y : terrainHeight(p.x, p.z)) + 0.105;
      // A hard, low chuck skims the surface and climbs after ignition.
      if (this.boom && !this.returning && p.y < floor) {
        p.y = floor;
        this.pitch = Math.max(this.pitch, 0.14);
      }
      if (stone || this.camp.hitsStand(p) || p.y < floor) {
        if (stone) p.copy(stone.point).addScaledVector(stone.normal, 0.19);
        else if (p.y < floor) p.y = floor;
        else p.copy(last);
        if (!this.boom) return this.retire(time, true);
        if (this.returning && (stone || this.camp.hitsStand(temp.copy(p).addScaledVector(this.vel, h)))) {
          // Pull up when the player has walked behind an obstruction.
          this.vel.set(0, 10, 0);
          p.y += 10 * h;
        } else this.vel.multiplyScalar(-0.45);
        this.returning = true;
      }
      if (!this.boom && this.nextFlare < flares.length && this.age >= flares[this.nextFlare][0])
        this.flarePair(time - (count - j - 1) * h);
      if (this.age >= ignition) this.wake.sample(this.age - ignition, this.root);
      if (this.age > (this.boom ? 10 : 6.62) || this.hover > 2.5) {
        if (this.boom) return this.reset();
        return this.retire(time);
      }
    }
    if (this.state !== 'air') return;
    this.root.material.uniforms.motor.value = this.spool;
    this.sound?.setPosition(p);
    this.sound?.setRate(0.65 + Math.min(1, this.vel.length() / 22) * 0.77);
    this.sound?.setGain(this.spool * 0.34);
    this.wake.fade(this.spool);
    this.spark += dt;
    if (this.spool > 0.04 && this.spark >= 0.016) {
      this.spark = 0;
      const size = (this.boom ? 0.079 : 0.11) + 0.28 * smoothstep(0.32, 2.18, this.age);
      let side = -1;
      this.pool.spawn(2, (i) => {
        temp
          .set(this.boom ? side * 0.213 : 0, 0, this.boom ? 0.126 : 0.252)
          .applyQuaternion(this.root.quaternion)
          .add(p);
        side = 1;
        this.pool.set(
          i,
          temp.x,
          temp.y,
          temp.z,
          0,
          0.08,
          0,
          0.38,
          1.24,
          1.8,
          time,
          0.105,
          size * this.spool,
          0,
          0.9,
          0,
        );
      });
    }
  }
}
