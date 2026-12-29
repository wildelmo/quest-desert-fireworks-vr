// The rocket, its tower and the pad. Everything out there shares one small
// material that reflects an analytic night (sky, floodlights, engine fire), so
// the chrome never samples a texture or adds a scene light.
import * as THREE from 'three';

export const BOOSTER_H = 70;
export const SHIP_BASE = 71.6;
export const STACK_H = SHIP_BASE + 50;
export const TOWER_X = 36;
export const BUNKER = [-26, 52]; // pad-local x, z
// The lift: a long open platform that reaches from the tower to within a few
// strides of the hull, clear of the arms. w and d are half sizes.
export const DECK = { x: 26.5, y: 0.35, z: 11, w: 9.5, d: 2.6, arms: 96, top: 128 };
export const FIN_Y = 63.6; // the arms carry the booster under its grid fins
const R = 4.5;

export function siteUniforms(pool) {
  return {
    uFire: { value: new THREE.Vector4(0, 0, 0, 0) }, // engine position, strength
    uFireTint: { value: new THREE.Color(1, 0.42, 0.12) },
    uFlood: { value: 1 },
    uPad: { value: new THREE.Vector3() },
    uLights: pool.uniforms.uLights,
    uTints: pool.uniforms.uTints,
    uFog: { value: new THREE.Color(0x3b2c47) },
  };
}

// finish: 0 painted, 1 bare steel, 2 heat tile, 3 to 5 the inside of an
// engine bell (center, middle and outer ring), white-hot while it burns
export function siteMaterial(shared) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uFrost: { value: 0 }, uSoot: { value: 0 }, uBurn: { value: new THREE.Vector3() } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 tint;
      attribute float finish;
      uniform vec4 uLights[8];
      uniform vec3 uTints[8];
      varying vec3 vLocal, vWorld, vNormal, vTint, vShells;
      varying float vFinish;
      void main() {
        vLocal = position;
        vec4 w = modelMatrix * vec4(position, 1.);
        vWorld = w.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vTint = tint;
        vFinish = finish;
        // fireworks breaking anywhere in the sky flicker across the steel
        vShells = vec3(0.);
        for (int i = 0; i < 8; i++) {
          vec3 l = uLights[i].xyz - w.xyz;
          float d2 = dot(l, l);
          vShells += uTints[i] * (uLights[i].w / (900. + d2 * 0.35))
            * max(0.12, dot(vNormal, l * inversesqrt(d2 + 1.)));
        }
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vLocal, vWorld, vNormal, vTint, vShells;
      varying float vFinish;
      uniform vec4 uFire;
      uniform vec3 uFireTint, uPad, uFog;
      uniform float uFlood, uFrost, uSoot;
      uniform vec3 uBurn;
      float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye);
        vec3 V = toEye / dist;
        vec3 N = normalize(vNormal);
        if (dot(N, V) < 0.) N = -N;
        float steel = step(0.5, vFinish) * step(vFinish, 1.5);
        float tile = step(1.5, vFinish) * step(vFinish, 2.5);
        float bell = step(2.5, vFinish);
        float burn = vFinish < 3.5 ? uBurn.x : vFinish < 4.5 ? uBurn.y : uBurn.z;

        // Rolled steel rings: each barrel section sits at a slightly
        // different angle, which breaks up the highlights as it moves.
        float ring = vLocal.y / 1.83;
        float seam = 1. - smoothstep(0.02, 0.05 + dist * 0.0002, abs(fract(ring) - 0.5) * -1. + 0.5);
        float id = floor(ring);
        vec3 M = normalize(N + steel * vec3(0., (hash(id) - 0.5) * 0.09, 0.)
          + steel * 0.03 * sin(vLocal.y * vec3(2.1, 0., 1.7) + id * 3.));

        float height = vWorld.y - uPad.y;
        float lamps = uFlood * exp(-max(height, 0.) / 95.);
        vec3 fireDir = uFire.xyz - vWorld;
        float fireD = length(fireDir);
        fireDir /= fireD;
        float fire = uFire.w / (1. + fireD * fireD * 0.0011);
        vec2 east = normalize(uPad.xz);

        vec3 r = reflect(-V, M);
        vec2 rh = normalize(r.xz + 1e-4);
        float front = -dot(rh, east);
        float side = rh.x * east.y - rh.y * east.x;
        vec3 env = mix(vec3(0.052, 0.045, 0.085), vec3(0.008, 0.011, 0.028), smoothstep(-0.02, 0.45, r.y));
        env = mix(vec3(0.035, 0.022, 0.02) + 0.05 * lamps, env, smoothstep(-0.12, 0.02, r.y));
        // two banks of floodlights and the moon, as long soft streaks
        env += vec3(0.86, 0.93, 1.) * lamps *
          (1.35 * exp2(-pow((side - 0.52) * 9., 2.)) * step(-0.2, front)
           + 0.42 * exp2(-pow((side + 0.66) * 5., 2.)) + 0.1 * max(front, 0.));
        env += vec3(0.1, 0.13, 0.2) * exp2(-pow((side + 0.2) * 7., 2.)) * step(0., front);
        float toFire = max(dot(r, fireDir), 0.);
        env += uFireTint * fire * (0.35 + 1.6 * toFire * toFire);
        env += vShells * 1.4;

        float lampLit = 0.3 + 0.7 * max(dot(N.xz, normalize(vec2(-east.x + 0.6 * east.y, -east.y - 0.6 * east.x))), 0.);
        vec3 lit = vec3(0.03, 0.035, 0.055) + vec3(0.36, 0.4, 0.47) * lamps * lampLit
          + uFireTint * fire * (0.3 + 1.1 * max(dot(N, fireDir), 0.)) + vShells;
        vec3 paint = vTint * lit;
        vec3 metal = env * vTint * (1. - 0.45 * seam);
        // supercooled propellant frosts the tank walls
        float rough = hash(floor(vLocal.y * 1.7) + floor(atan(vLocal.x, vLocal.z) * 5.) * 17.);
        float tank = smoothstep(4., 9., vLocal.y) * (1. - smoothstep(54., 60., vLocal.y));
        metal = mix(metal, vec3(0.8, 0.88, 0.95) * lit, uFrost * tank * (0.5 + 0.3 * rough));
        metal *= 1. - uSoot * 0.72 * (1. - smoothstep(6., 44., vLocal.y + rough * 9.));
        vec3 col = mix(paint, metal, steel);
        col = mix(col, vTint * lit + env * 0.09, tile);
        col = mix(col, vec3(0.05) * lit + burn * vec3(3.4, 2.3, 1.25) * vTint.x, bell);
        float haze = 1. - exp(-pow(dist * 0.0021, 2.)) ;
        col = mix(col, uFog, haze * exp(-max(height, 0.) / 160.));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return material;
}

const STEEL = [0.92, 0.95, 1], TILE = [0.045, 0.047, 0.056], DARK = [0.09, 0.095, 0.11];

// Collect indexed pieces into one vertex-painted mesh.
class Kit {
  constructor() {
    this.p = []; this.n = []; this.c = []; this.f = []; this.i = [];
  }
  add(geo, color, finish = 0, matrix) {
    if (matrix) geo.applyMatrix4(matrix);
    const { position, normal } = geo.attributes;
    const base = this.f.length;
    for (let i = 0; i < position.count; i++) {
      this.p.push(position.getX(i), position.getY(i), position.getZ(i));
      this.n.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      this.c.push(...color);
      this.f.push(finish);
    }
    if (geo.index) for (const k of geo.index.array) this.i.push(base + k);
    else for (let k = 0; k < position.count; k++) this.i.push(base + k);
    geo.dispose();
    return this;
  }
  tube(r0, r1, y0, y1, color, finish, n = 20) {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, n, 1, true);
    return this.add(g.translate(0, (y0 + y1) / 2, 0), color, finish);
  }
  // A square beam without end caps
  beam(a, b, t, color = [0.36, 0.4, 0.48]) {
    const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from);
    const g = new THREE.CylinderGeometry(t * 0.71, t * 0.71, way.length(), 4, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
    return this.add(g, color, 0, new THREE.Matrix4().compose(from.addScaledVector(way, 0.5), q, new THREE.Vector3(1, 1, 1)));
  }
  box(x, y, z, w, h, d, color = DARK, turn = 0) {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    return this.add(turn ? g.rotateY(turn) : g, color);
  }
  build(material, name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('finish', new THREE.Float32BufferAttribute(this.f, 1));
    g.setIndex(this.i);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    return mesh;
  }
}

export function boosterModel(material) {
  const k = new Kit();
  k.tube(R, R, 3, BOOSTER_H, STEEL, 1);
  k.tube(R * 1.03, R * 1.005, 0, 3, TILE, 2);
  k.add(new THREE.CircleGeometry(R, 20).rotateX(Math.PI / 2).translate(0, 0.5, 0), DARK);
  k.tube(R * 0.99, R * 0.99, BOOSTER_H, SHIP_BASE, TILE, 2);
  k.add(new THREE.CircleGeometry(R, 20).rotateX(-Math.PI / 2).translate(0, BOOSTER_H + 0.2, 0), DARK);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.5;
    k.box(R + 0.25, 15, 0, 0.8, 22, 1.5, TILE, a); // chines
    const f = (i * Math.PI) / 2 + Math.PI / 4;
    for (let j = 0; j < 3; j++) k.box(R + 2.4, 65, -1.8 + j * 1.8, 4.8, 1.1, 0.16, DARK, f);
    for (let j = 0; j < 2; j++) k.box(R + 2.1 + j * 2.4, 65, 0, 0.16, 1.1, 3.8, DARK, f);
  }
  return k.build(material, 'Booster');
}

// From camp a coarse ring of bells is enough. Up close you can count all 33.
export const ENGINE_RINGS = [[20, 3.72], [10, 2.25], [3, 0.85]];
export function enginesModel(material, fine) {
  const k = new Kit();
  for (const [n, q] of fine ? ENGINE_RINGS : [[10, 3.7], [3, 1.3]]) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (!fine) { k.add(new THREE.CylinderGeometry(0.4, 0.8, 1.5, 6, 1, true).translate(q * Math.cos(a), -0.45, q * Math.sin(a)), DARK); continue; }
    const bell = [[0.2, 0.75], [0.17, 0.45], [0.36, 0.05], [0.49, -0.5], [0.56, -1.2]].map(([r, y]) => new THREE.Vector2(r, y));
    const x = q * Math.cos(a), z = q * Math.sin(a), hot = n === 3 ? 3 : n === 10 ? 4 : 5;
    k.add(new THREE.LatheGeometry(bell, 12).translate(x, 0, z), [0.3, 0.27, 0.26]);
    // the inner wall and a blazing throat
    k.add(new THREE.CylinderGeometry(0.26, 0.53, 1.1, 12, 1, true).translate(x, -0.66, z), [0.42, 1, 1], hot);
    k.add(new THREE.CircleGeometry(0.3, 10).rotateX(Math.PI / 2).translate(x, -0.14, z), [1, 1, 1], hot);
  }
  return k.build(material, fine ? 'Engines, close' : 'Engines');
}

export function shipModel(material) {
  const k = new Kit();
  const profile = [new THREE.Vector2(R, 0), new THREE.Vector2(R, 33)];
  for (let i = 1; i <= 8; i++) {
    const u = i / 8;
    profile.push(new THREE.Vector2(R * Math.pow(1 - Math.pow(u, 1.75), 0.62), 33 + 17 * u));
  }
  k.add(new THREE.LatheGeometry(profile, 20), STEEL, 1);
  // the heat shield wraps the far half, seen as a dark edge from camp
  k.add(new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p.x * 1.012 + 0.01, p.y)), 10, Math.PI * 0.56, Math.PI), TILE, 2);
  k.add(new THREE.CircleGeometry(R, 20).rotateX(Math.PI / 2).translate(0, 0.4, 0), DARK);
  const flap = (points, y) => {
    for (const s of [-1, 1]) {
      const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.55, bevelEnabled: false }).translate(R * 0.93, y, -0.25);
      k.add(s < 0 ? g.rotateY(Math.PI) : g, TILE, 2);
    }
  };
  flap([[0, 0], [4.3, 1], [4.3, 7.5], [0, 15]], 1);
  flap([[-0.5, 0], [3.1, 0.8], [2.5, 4.6], [-1.1, 8.4]], 34);
  return k.build(material, 'Ship');
}

export const TOWER_H = 146;
const W = 5.5;
export function towerModel(material) {
  const k = new Kit();
  const x = TOWER_X;
  for (const a of [-W, W]) for (const b of [-W, W]) k.beam([x + a, 0, b], [x + a, TOWER_H, b], 1.15);
  const step = 14.6;
  for (let i = 0; i < 10; i++) {
    const y = i * step, up = y + step, s = i % 2 ? 1 : -1;
    for (const e of [-W, W]) {
      k.beam([x - W, up, e], [x + W, up, e], 0.75);
      k.beam([x + e, up, -W], [x + e, up, W], 0.75);
      k.beam([x - W * s, y, e], [x + W * s, up, e], 0.55);
      k.beam([x + e, y, -W * s], [x + e, up, W * s], 0.55);
    }
  }
  k.beam([x, TOWER_H, 0], [x, TOWER_H + 14, 0], 0.5);
  // launch table
  const pale = [0.3, 0.31, 0.33];
  k.add(new THREE.RingGeometry(5.1, 10.5, 16).rotateX(-Math.PI / 2).translate(0, 17.4, 0), pale);
  k.tube(10.5, 10.5, 14.2, 17.4, pale, 0, 16);
  k.tube(5.1, 5.1, 14.2, 17.4, DARK, 0, 16);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * Math.PI) / 3;
    k.beam([Math.cos(a) * 9.4, 0, Math.sin(a) * 9.4], [Math.cos(a) * 9.4, 14.4, Math.sin(a) * 9.4], 2, pale);
  }
  // tank farm
  for (let i = 0; i < 3; i++)
    k.add(new THREE.CylinderGeometry(3.6, 3.6, 13, 12).translate(-39 - i * 9, 6.5, -20), [0.6, 0.62, 0.66]);
  // the bunker: a blast wall open to the sky, so the rocket fills it
  const [bx, bz] = BUNKER;
  k.box(bx, 0.42, bz - 1.75, 5.4, 0.95, 0.6, pale);
  for (const e of [-1, 1]) k.box(bx + e * 2.7, 0.85, bz - 0.4, 0.6, 1.8, 3.2, pale);
  for (const e of [-3.6, -0.4]) k.beam([x + e, 0, W + 2.6], [x + e, TOWER_H - 6, W + 2.6], 0.35); // lift rails
  k.add(new THREE.CircleGeometry(30, 20).rotateX(-Math.PI / 2).translate(0, 0.12, 0), [0.17, 0.17, 0.18]);
  return k.build(material, 'Launch tower');
}

// One arm, hinged at the tower's face. side = +1 reaches along the near side.
export function armModel(material, side) {
  const k = new Kit(), L = -TOWER_X + W - 5;
  const z = side * 0.7;
  k.beam([0, 0, z], [L, 0, z], 1.25).beam([0, 6, z], [L, 6, z], 0.95);
  for (let i = 0; i < 6; i++) {
    const a = (L * i) / 6, b = (L * (i + 1)) / 6;
    k.beam([a, i % 2 ? 6 : 0, z], [b, i % 2 ? 0 : 6, z], 0.55);
  }
  k.beam([L, 0, z], [L, 6, z], 0.9);
  return k.build(material, side > 0 ? 'Near arm' : 'Far arm');
}

export function liftModel(material) {
  const k = new Kit(), { w, d } = DECK, steel = [0.2, 0.22, 0.25], rail = [0.75, 0.55, 0.12];
  k.box(0, -0.12, 0, w * 2, 0.24, d * 2, steel);
  for (const y of [0.55, 1.05]) {
    for (const e of [-1, 1]) {
      k.beam([-w, y, e * d], [w, y, e * d], 0.06, rail);
      k.beam([e * w, y, -d], [e * w, y, d], 0.06, rail);
    }
  }
  for (const x of [-w, -w / 2, 0, w / 2, w]) for (const e of [-1, 1]) k.beam([x, 0, e * d], [x, 1.05, e * d], 0.06, rail);
  // the truss that carries it, back to the tower rails
  for (const e of [-1, 1]) {
    k.beam([-w, -0.2, e * d], [w, -2.6, e * d], 0.22).beam([w - 0.4, -2.8, e * d], [w - 0.4, 0, e * d], 0.3);
    for (const x of [-3, 2, 6]) k.beam([x, 0, e * d], [x + 2, -1.4 - x * 0.11, e * d], 0.14);
  }
  return k.build(material, 'Lift');
}

// Things everyone knows the size of. Only drawn when you are near the pad.
// The crew and their trucks clear the pad for a launch.
export function yardModels(material) {
  const yard = new Kit(), crew = new Kit();
  let k = crew;
  const at = (x, y, z, turn = 0) => new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
  const person = (x, y, z, turn, vest = [0.95, 0.42, 0.05], up = false) => {
    const m = at(x, y, z, turn), cloth = [0.1, 0.13, 0.2], skin = [0.5, 0.34, 0.25];
    const limb = (r0, r1, a, b, color) => {
      const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
      k.add(new THREE.CylinderGeometry(r1, r0, way.length(), 7), color, 0,
        m.clone().multiply(new THREE.Matrix4().compose(from.addScaledVector(way, 0.5), q, new THREE.Vector3(1, 1, 1))));
    };
    for (const e of [-1, 1]) {
      limb(0.07, 0.095, [e * 0.12, 0.05, 0], [e * 0.09, 0.86, 0], cloth);
      k.add(new THREE.BoxGeometry(0.1, 0.09, 0.27).translate(e * 0.12, 0.045, 0.05), DARK, 0, m);
      if (up && e > 0) {
        limb(0.055, 0.05, [0.23, 1.4, 0], [0.42, 1.62, 0.12], vest);
        limb(0.045, 0.04, [0.42, 1.62, 0.12], [0.36, 1.92, 0.2], skin);
      } else {
        limb(0.055, 0.05, [e * 0.23, 1.4, 0], [e * 0.31, 1.12, 0.02], vest);
        limb(0.045, 0.04, [e * 0.31, 1.12, 0.02], [e * 0.28, 0.86, 0.12], skin);
      }
    }
    limb(0.16, 0.21, [0, 0.84, 0], [0, 1.44, 0], vest);
    limb(0.175, 0.19, [0, 1.06, 0], [0, 1.12, 0], [0.85, 0.88, 0.8]);
    const tip = up ? -0.45 : 0;
    k.add(new THREE.SphereGeometry(0.105, 9, 7), skin, 0, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.6, 0.02)));
    k.add(new THREE.SphereGeometry(0.135, 10, 4, 0, 6.3, 0, 1.6).rotateX(tip), [0.95, 0.93, 0.85], 0, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.63, 0.01)));
  };
  const truck = (x, z, turn, paint) => {
    const m = at(x, 0, z, turn);
    const slab = (points, width, color) => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b))), { depth: width, bevelEnabled: false });
      k.add(g.translate(0, 0, -width / 2), color, 0, m);
    };
    slab([[-2.8, 0.5], [2.75, 0.5], [2.8, 0.95], [2.6, 1.12], [1.15, 1.2], [-2.8, 1.2]], 1.92, paint);
    slab([[-0.75, 1.2], [1.15, 1.2], [0.45, 1.86], [-0.65, 1.86]], 1.68, paint);
    slab([[-0.62, 1.24], [0.98, 1.24], [0.4, 1.78], [-0.56, 1.78]], 1.7, DARK);
    k.add(new THREE.BoxGeometry(1.85, 0.03, 1.6).translate(-1.8, 1.21, 0), DARK, 0, m);
    k.add(new THREE.PlaneGeometry(1.5, 0.76).rotateY(Math.PI / 2).rotateZ(0.815).translate(0.83, 1.54, 0), DARK, 0, m);
    for (const a of [-1.8, 1.75]) for (const e of [-1, 1])
      k.add(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 14).rotateX(Math.PI / 2).translate(a, 0.4, e * 0.86), [0.03, 0.03, 0.035], 0, m);
  };
  const ladder = (x, z, y0, y1, turn) => {
    const m = at(x, 0, z, turn), pale = [0.55, 0.57, 0.6];
    for (const e of [-0.22, 0.22]) k.add(new THREE.BoxGeometry(0.05, y1 - y0, 0.05).translate(e, (y0 + y1) / 2, 0), pale, 0, m);
    for (let y = y0 + 0.3; y < y1; y += 0.3) k.add(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 4, 1, true).rotateZ(Math.PI / 2).translate(0, y, 0), pale, 0, m);
    for (let y = y0 + 2.4; y < y1; y += 1.2) // safety cage
      k.add(new THREE.TorusGeometry(0.38, 0.025, 3, 8, Math.PI).rotateX(Math.PI / 2).translate(0, y, 0.02), [0.8, 0.6, 0.12], 0, m);
  };
  truck(...YARD.truck, [0.62, 0.64, 0.66]);
  truck(-24, -9, 1.9, [0.42, 0.06, 0.05]);
  person(6.2, 0, 16.2, 2.6, undefined, true);
  person(4.9, 0, 16.6, 3.4, [0.75, 0.9, 0.1]);
  person(-3.4, 0, 5.6, 2.2);
  person(-19, 0, -6, 1.4, [0.75, 0.9, 0.1]);
  // two on the launch table, right beside the engines
  person(-3.6, 17.4, 7.4, -0.5, undefined, true);
  person(1.2, 17.4, 8.4, 0.5, [0.75, 0.9, 0.1]);
  k = yard;
  for (let i = 0; i < 24; i++) { // a railing around the table
    const a = (i / 24) * Math.PI * 2, b = ((i + 1) / 24) * Math.PI * 2, r = 10.3;
    k.beam([r * Math.cos(a), 17.4, r * Math.sin(a)], [r * Math.cos(a), 18.5, r * Math.sin(a)], 0.05, [0.75, 0.55, 0.12]);
    for (const y of [17.95, 18.5]) k.beam([r * Math.cos(a), y, r * Math.sin(a)], [r * Math.cos(b), y, r * Math.sin(b)], 0.05, [0.75, 0.55, 0.12]);
  }
  ladder(0, 10.75, 0, 18.4, 0);
  // a hut with a door, by the tower's foot
  k.box(25, 1.5, -5, 5, 3, 3.4, [0.5, 0.5, 0.48]);
  k.box(25, 3.06, -5, 5.4, 0.14, 3.8, DARK);
  k.box(24, 1.05, -3.27, 0.92, 2.1, 0.06, [0.12, 0.22, 0.36]);
  k.box(26.2, 1.6, -3.28, 1.1, 0.8, 0.05, [1.6, 1.25, 0.7]);
  // crews on the tower, met on the way up
  for (const [y, vest] of [[29.2, undefined], [58.4, [0.75, 0.9, 0.1]], [102.2, undefined]]) {
    k.box(TOWER_X + 1.5, y + 0.4, 3.6, 5, 0.12, 2.6, [0.2, 0.22, 0.25]);
    k = crew;
    person(TOWER_X - 0.2, y + 0.46, 3.9, -0.6, vest, true);
    k = yard;
    for (const h of [0.55, 1.1]) k.beam([TOWER_X - 1, y + 0.4 + h, 4.9], [TOWER_X + 4, y + 0.4 + h, 4.9], 0.05, [0.75, 0.55, 0.12]);
  }
  return [yard.build(material, 'Pad yard'), crew.build(material, 'Pad crew')];
}
export const YARD = { truck: [8.6, 18.4, 2.75] };

// Work lights as points: a glow each, and no triangles.
export function lampModel(time, crew) {
  const p = [], c = [];
  const lamp = (x, y, z, r, g, b, blink = 0) => { p.push(x, y, z); c.push(r, g, b, blink); };
  for (let i = 0; i <= 9; i++) for (const e of [-1, 1]) for (const f of [-1, 1])
    lamp(TOWER_X + e * (W + 0.7), 14.6 * i + 4, f * (W + 0.7), 1, 0.78, 0.45);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    lamp(10.7 * Math.cos(a), 16.6, 10.7 * Math.sin(a), 0.8, 0.9, 1);
  }
  lamp(TOWER_X, TOWER_H + 14.3, 0, 1, 0.08, 0.04, 1);
  for (const e of [-1, 1]) lamp(TOWER_X + e * 6, TOWER_H + 0.6, 6, 1, 0.08, 0.04, 1);
  const [tx, tz, turn] = YARD.truck;
  for (const e of [-0.7, 0.7]) lamp(tx + 2.85 * Math.cos(turn) + e * Math.sin(turn), 0.85, tz - 2.85 * Math.sin(turn) + e * Math.cos(turn), 1, 0.95, 0.8, 2);
  lamp(24, 2.5, -3.1, 1, 0.8, 0.5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(c, 4));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uTime: time, uCrew: crew }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 tint;
      uniform float uTime, uCrew;
      varying vec3 vTint;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        mv.z += 0.6; // clear of the beam it hangs on
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(1100. / max(-mv.z, 1.), 5., 64.);
        vTint = tint.rgb * mix(1., 0.12 + 0.88 * smoothstep(0.2, 0.8, sin(uTime * 2.6)), step(0.5, tint.a) * step(tint.a, 1.5)) * mix(1., uCrew, step(1.5, tint.a));
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.;
        float glow = max(0., 1. - r);
        gl_FragColor = vec4(vTint * (0.55 * glow * glow + smoothstep(0.24, 0.1, r)), 1.);
        #include <colorspace_fragment>
      }`,
  }));
  points.name = 'Work lights';
  return points;
}
