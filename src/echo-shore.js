import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32, smoothstep } from './utils.js';

// Cross sections run up the western bank, over the span and down to the
// water. First four columns trace the two edges in the atlas. Depth and
// westward reach are in metres, independent of the crop of the artwork.
const sections = [
  [24, 720, 333, 720, 14, 31],
  [24, 623, 333, 623, 14, 31],
  [42, 592, 309, 592, 12.7, 24],
  [27, 569, 287, 569, 11.9, 22],
  [30, 558, 281, 558, 12.1, 21.7],
  [27, 542, 270, 542, 11.4, 17.4],
  [25, 497, 247, 492, 10.1, 15.9],
  [25, 473, 238, 465, 9.8, 16.5],
  [23, 461, 237, 458, 9.3, 15.7],
  [29, 441, 232, 443, 8.3, 11.3],
  [24, 394, 229, 409, 8.1, 9.8],
  [24, 365, 236, 399, 8.6, 10.9],
  [23, 348, 241, 392, 8.3, 10.6],
  [27, 310, 246, 383, 7.9, 6.2],
  [24, 261, 267, 365, 7.3, 4.5],
  [25, 226, 277, 356, 7.5, 5.3],
  [33, 170, 286, 349, 6.5, 3.8],
  [46, 128, 293, 344, 6.2, 2.3],
  [57, 89, 308, 338, 5.9, 0.8],
  [88, 65, 324, 331, 6],
  [125, 60, 367, 314, 6.6],
  [189, 61, 409, 305, 7],
  [274, 73, 445, 312, 6.7],
  [348, 106, 488, 331, 6.4],
  [415, 126, 520, 350, 6.3],
  [494, 158, 550, 383, 6],
  [549, 196, 579, 416, 6.4],
  [619, 226, 591, 449, 6.7],
  [666, 281, 600, 481, 6.8],
  [699, 344, 608, 512, 7],
  [740, 395, 609, 530, 7.4],
  [775, 470, 605, 549, 7.7],
  [793, 536, 597, 575, 8.4],
  [827, 623, 585, 623, 9.6],
  [827, 720, 585, 720, 9.6],
];
export const ARCH = { x: -44, z: -57, yaw: 0.52, scale: 0.076 };
const cs = Math.cos(ARCH.yaw),
  sn = Math.sin(ARCH.yaw);
// Keep the full opening walkable. The end sections are ellipses in the
// arch's own coordinate system, with a small clearance for the viewer.
const feet = [sections[0], sections.at(-1)].map(([ox, , ix, , depth, reach = 0]) => {
  const a = (ox - 422) * ARCH.scale - reach;
  const b = (ix - 422) * ARCH.scale;
  return { center: (a + b) / 2, width: Math.abs(b - a) / 2 + 0.6, depth: depth + 0.8 };
});

export function clearArch(x, z, rig) {
  const u = cs * (x - ARCH.x) - sn * (z - ARCH.z);
  const v = sn * (x - ARCH.x) + cs * (z - ARCH.z);
  if (Math.abs(v) > 15) return true;
  for (const foot of feet) {
    const du = u - foot.center;
    const r2 = (du / foot.width) ** 2 + (v / foot.depth) ** 2;
    if (r2 < 1) {
      if (rig) {
        // Project along the ellipse normal to let the rig slide around it.
        const nx = du / foot.width ** 2;
        const nz = !du && !v ? 1 : v / foot.depth ** 2;
        const a = (nx / foot.width) ** 2 + (nz / foot.depth) ** 2;
        const b = nx * du / foot.width ** 2 + nz * v / foot.depth ** 2;
        const dist = (Math.sqrt(b * b + a * (1.0001 - r2)) - b) / a;
        rig.position.x += (cs * nx + sn * nz) * dist;
        rig.position.z += (cs * nz - sn * nx) * dist;
      }
      return false;
    }
  }
  return true;
}

const sides = 28;
function archGeometry() {
  const random = mulberry32(615);
  const xyz = [],
    uv = [],
    shade = [],
    indices = [];
  const N = sides;
  sections.forEach(([ox, oy, ix, iy, depth, reach = 0], j) => {
    for (let k = 0; k < N; k++) {
      const t = (k * Math.PI * 2) / N,
        c = Math.cos(t);
      const u = 0.5 - 0.5 * c;
      const px = ox + (ix - ox) * u,
        py = oy + (iy - oy) * u;
      const base = j < 2 || j >= sections.length - 2;
      const rib = Math.sin(t * 5 + j * 0.22) + 0.55 * Math.cos(t * 8);
      const z = depth * Math.sin(t) * (base ? 1 : 0.97 + 0.068 * rib + 0.08 * random());
      const x = (px - 422) * ARCH.scale - reach * (1 - u);
      const relief = base ? 0 : (random() - 0.5) * 0.53;
      xyz.push(x + relief, (623 - py) * ARCH.scale + relief * 0.72, z);
      // Ease around both lips into opaque stone, including the underside.
      // Linear angular distance avoids pinching the texture at grazing angles.
      const w = Math.acos(c) / Math.PI;
      const st = 0.05 + 0.90 * (0.6 * u + 0.4 * w) + 0.035 * Math.sin(t + j * 0.43);
      const row = oy > 700 ? 519 : Math.min(616, oy + (iy - oy) * st + 9 * Math.sin(t * 2));
      uv.push((ox + (ix - ox) * st) / 2172, 1 - row / 724);
      shade.push(0.65 + 0.34 * Math.abs(Math.sin(t)) + 0.065 * rib + 0.07 * random());
      if (j) {
        const a = j * N + k,
          b = j * N + ((k + 1) % N);
        indices.push(a - N, b - N, b, a - N, b, a);
      }
    }
  });
  // Close the two buried soles as well, so every edge has two faces.
  const end = (sections.length - 1) * N;
  for (let k = 1; k < N - 1; k++) {
    indices.push(0, k, k + 1, end, end + k + 1, end + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(indices);
  g.rotateY(ARCH.yaw).translate(ARCH.x, 0, ARCH.z);
  return g;
}

// Build once. Shots sweep the same triangles that go to the GPU. Cull the
// entire arch first, then each band. No scene raycasts or per-star updates.
const rock = archGeometry();
rock.computeBoundingBox();
const vertices = Array.from({ length: rock.attributes.position.count }, (_, i) =>
  new THREE.Vector3().fromBufferAttribute(rock.attributes.position, i)
);
const bands = [];
const index = rock.index.array;
for (let i = 0; i < index.length; i += sides * 6) {
  const end = Math.min(i + sides * 6, index.length);
  const box = new THREE.Box3();
  for (let j = i; j < end; j++) box.expandByPoint(vertices[index[j]]);
  bands.push({ box, start: i, end });
}
const sweep = new THREE.Box3(), ray = new THREE.Ray(), point = new THREE.Vector3();
export function traceArch(from, to) {
  sweep.makeEmpty().expandByPoint(from).expandByPoint(to);
  if (!sweep.intersectsBox(rock.boundingBox)) return null;
  ray.origin.copy(from);
  ray.direction.subVectors(to, from);
  const length = ray.direction.length();
  if (length < 1e-8) return null;
  ray.direction.divideScalar(length);
  let distance = length, face = -1;
  for (const band of bands) {
    if (!sweep.intersectsBox(band.box)) continue;
    for (let i = band.start; i < band.end; i += 3) {
      const a = vertices[index[i]], b = vertices[index[i+1]], c = vertices[index[i+2]];
      if (!ray.intersectTriangle(a, b, c, false, point)) continue;
      const d = point.distanceTo(from);
      if (d <= distance) {
        distance = d;
        face = i;
      }
    }
  }
  if (face < 0) return null;
  const normal = THREE.Triangle.getNormal(
    vertices[index[face]], vertices[index[face + 1]], vertices[index[face + 2]], new THREE.Vector3()
  );
  if (normal.dot(ray.direction) > 0) normal.negate();
  return { point: ray.at(distance, new THREE.Vector3()), normal, fraction: distance / length };
}

// Thousands of sparks can be born against a pillar in one frame. Bake a
// one-metre shell of the same mesh once, so only physical shots, skips and
// teleports need triangle tests. Pad each cell by half a spark step.
const gridMin = rock.boundingBox.min.clone().floor().addScalar(-1);
const gridSize = rock.boundingBox.max.clone().ceil().sub(gridMin).addScalar(1);
const { x: nx, y: ny, z: nz } = gridSize;
const surface = new Uint8Array(nx * ny * nz);
function bakeSurface() {
  const tri = new THREE.Triangle(), cell = new THREE.Box3(), bounds = new THREE.Box3();
  for (let i = 0; i < index.length; i += 3) {
    tri.set(vertices[index[i]], vertices[index[i + 1]], vertices[index[i + 2]]);
    for (const v of [tri.a, tri.b, tri.c]) v.sub(gridMin);
    bounds.setFromPoints([tri.a, tri.b, tri.c]).expandByScalar(.25);
    const lo = bounds.min.floor(), hi = bounds.max.floor();
    for (let z = lo.z; z <= hi.z; z++) for (let y = lo.y; y <= hi.y; y++) {
      for (let x = lo.x; x <= hi.x; x++) {
        const j = x + nx * (y + ny * z);
        if (surface[j]) continue;
        cell.min.set(x - .25, y - .25, z - .25);
        cell.max.set(x + 1.25, y + 1.25, z + 1.25);
        if (cell.intersectsTriangle(tri)) surface[j] = 1;
      }
    }
  }
}
bakeSurface();

// Limit the existing GPU fade once on spawn, with no per-frame checks.
export function sparkLife(x, y, z, vx, vy, vz, life, gravity, drag) {
  const { min, max } = rock.boundingBox;
  if (x + Math.min(0, vx) * life > max.x || x + Math.max(0, vx) * life < min.x) return life;
  const d = Math.max(drag, .0001);
  const k = -Math.expm1(-d * life) / d;
  const dx = vx * k, dz = vz * k;
  if (x + Math.min(0, dx) > max.x || x + Math.max(0, dx) < min.x ||
      z + Math.min(0, dz) > max.z || z + Math.max(0, dz) < min.z) return life;
  const g = 9.81 * gravity / d;
  if (g >= 0 && Math.min(y, y + vy * k - g * (life - k)) > max.y) return life;

  // Each velocity component is monotone under linear drag. Bound the
  // displacement per step by its largest endpoint speed and integrate
  // with the same closed form as the shaders, using one exponential.
  const endVy = vy * (1 - d * k) - 9.81 * gravity * k;
  const speed = Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vz), Math.abs(endVy));
  const steps = Math.max(1, Math.ceil(life * speed * 2));
  const dt = life / steps, step = -Math.expm1(-d * dt) / d;
  let s = 0;
  for (let i = 0; i <= steps; i++, s += (1 - d * s) * step) {
    const ix = Math.floor(x + vx * s - gridMin.x);
    if (ix < 0 || ix >= nx) continue;
    const iz = Math.floor(z + vz * s - gridMin.z);
    if (iz < 0 || iz >= nz) continue;
    const iy = Math.floor(y + vy * s - g * (i * dt - s) - gridMin.y);
    if (iy >= 0 && iy < ny && surface[ix + nx * (iy + ny * iz)]) return Math.max(.001, (i - .5) * dt);
  }
  return life;
}

// Elevation angles in hundredths of a degree. 141 radial maxima from the
// Aravaipa valley, 65–126 degrees true, derived from Mapzen Terrain Tiles.
// The dome is at sample 73, on the near shoulder for visibility in VR.
// prettier-ignore
const skyline = [
  317, 317, 314, 314, 316, 305, 301, 303, 303, 302, 304, 302, 299, 296, 296, 299,
  299, 294, 287, 286, 283, 278, 281, 283, 288, 287, 296, 306, 323, 338, 356, 348,
  359, 348, 345, 357, 357, 365, 365, 368, 375, 386, 384, 406, 416, 418, 416, 417,
  423, 425, 432, 444, 448, 440, 424, 443, 449, 450, 451, 448, 442, 435, 447, 445,
  438, 420, 413, 397, 397, 390, 401, 408, 397, 393, 402, 400, 385, 367, 349, 341,
  339, 329, 320, 309, 297, 293, 297, 293, 280, 280, 278, 279, 269, 254, 244, 245,
  230, 224, 215, 200, 189, 178, 178, 173, 168, 162, 160, 160, 158, 155, 150, 149,
  145, 142, 141, 143, 140, 140, 135, 137, 138, 137, 134, 137, 133, 131, 128, 127,
  127, 127, 128, 128, 128, 127, 128, 127, 124, 122, 119, 121, 119,
];
function mountainGeometry() {
  const xyz = [],
    rgb = [],
    uv = [],
    indices = [],
    random = mulberry32(1398);
  const angle = (i) => THREE.MathUtils.degToRad(4 + (61 * i) / 140);
  const height = (i) => skyline[i] * 0.32 * smoothstep(0, 28, i) * (1 - smoothstep(120, 140, i));
  const vertex = (x, y, z, r, g, b) => {
    xyz.push(x, y, z);
    rgb.push(r, g, b);
    return xyz.length / 3 - 1;
  };
  // The shaded relief and the skyline share the same radial samples.
  // Negative U marks the solid-color observatory and trees.
  const rows = 4;
  for (let i = 0; i < skyline.length; i++) {
    const h = height(i),
      rib = 0.5 + 0.24 * Math.sin(i * 0.85) + random() * 0.28;
    for (let j = 0; j < rows; j++) {
      const t = j / (rows - 1),
        a = angle(i);
      const depth = 590 - t * 75 + 12 * rib;
      const y = j === rows - 1 ? -36 : h * (1 - t);
      const id = vertex(Math.sin(a) * depth, y, -Math.cos(a) * depth, 0, 0, 0);
      uv.push(i / 140, 1 - t);
      if (i && j) indices.push(id - rows - 1, id - 1, id, id - rows - 1, id, id - rows);
    }
  }
  const a = angle(73),
    base = height(73) - 5;
  // A silver shuttered hemisphere and the low, offset astronomy building.
  // Bake the pine silhouettes and window highlights into the same draw.
  function part(g, x, y, z, color, metal = false) {
    const start = xyz.length / 3,
      p = g.attributes.position,
      n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + x,
        v = p.getZ(i) + z - 590;
      const lit = 0.62 + 0.38 * Math.max(0, n.getY(i) * 0.6 - n.getX(i) * 0.8);
      const s = metal && Math.abs(p.getX(i) - 1.7) < 1 ? 0.38 : lit;
      vertex(csA * u - snA * v, base + y + p.getY(i), snA * u + csA * v, color[0] * s, color[1] * s, color[2] * s);
      uv.push(-1, -1);
    }
    for (const i of g.index.array) indices.push(start + i);
    g.dispose();
  }
  const snA = Math.sin(a),
    csA = Math.cos(a);
  part(new THREE.BoxGeometry(23, 7, 10), 4, -1, 6, [0.27, 0.23, 0.32]);
  part(new THREE.BoxGeometry(24, 1, 11), 4, 2.6, 6, [0.45, 0.41, 0.52]);
  part(new THREE.CylinderGeometry(7.9, 8, 8, 16), 0, 4, 8, [0.43, 0.39, 0.49]);
  part(new THREE.SphereGeometry(7.8, 20, 7, 0, Math.PI * 2, 0, Math.PI / 2), 0, 8, 8, [1, 0.96, 0.92], true);
  for (let i = -2; i <= 2; i++) part(new THREE.BoxGeometry(1.05, 1.15, 0.4), i * 2.55, 5.8, 16, [1.8, 1.12, 0.36]);
  for (let i = 0; i < 58; i++) {
    const u = (random() - 0.5) * 95;
    if (u > -8 && u < 9) continue;
    const y = height(Math.round(73 + u / 4.52)) - base;
    part(new THREE.ConeGeometry(1.6 + random(), 5 + random() * 6, 4), u, y - 1, 14 + random() * 6, [0.09, 0.11, 0.19]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  return g;
}

export function buildEchoShore(scene) {
  const map = new THREE.TextureLoader().load('assets/textures/echo-arch.webp');
  map.anisotropy = 2;
  const wash = { value: new THREE.Color(0, 0, 0) };
  // Low, layered mesas between the two landmarks. They follow the outer
  // rim beyond the walkable terrain and share the arch texture.
  const rim = new THREE.PlaneGeometry(1, 1, 224, 1);
  const { position, uv } = rim.attributes;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    const a = THREE.MathUtils.degToRad(u * 143 - 93);
    const d = 477 + Math.sin(u * 26) * 11;
    const s = Math.abs(u - 0.374) / 0.626;
    const end = (1 - smoothstep(0.935, 1, s)) * smoothstep(0, 0.055, u);
    const px = 850 + 1070 * s;
    const top = s < 0.58 ? 128 : 260;
    // Bring the distant foothills down to the ground at both ends.
    const y = v * top * end - 11;
    position.setXYZ(i, Math.sin(a) * d, y * 0.4 - 1.5, -Math.cos(a) * d);
    uv.setXY(i, px / 2172, 1 - (622 - v * top) / 724);
  }
  // Negative shade denotes the cutout within the same stone batch.
  rim.deleteAttribute('normal');
  rim.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(uv.count).fill(-1), 1));
  const arch = new THREE.Mesh(
    mergeGeometries([rock, rim]),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uShore: { value: map }, uWash: wash },
      vertexShader: `attribute float shade; varying vec3 v; varying vec2 grain;
    void main(){
      v=vec3(uv,shade);
      grain=vec2(position.x + .35*position.z,position.y+.31*position.z)*vec2(.071,.11);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader: `uniform sampler2D uShore;uniform vec3 uWash;varying vec3 v;varying vec2 grain;
    void main(){
      vec2 st=v.xy;
      // Continue with foothills beyond the last needle, before the second
      // observatory in the original art.
      vec4 texel=texture2D(uShore,st);
      if(v.z<0.){
        if(st.x>1788./2172.){
          float x=st.x*2172.;
          vec2 foothill=vec2((1639.-(x-1788.)*2.)/2172.,st.y);
          texel=mix(texel,texture2D(uShore,foothill),smoothstep(1788.,1840.,x));
        }
        if(texel.a<.45)discard;
        gl_FragColor=vec4(texel.rgb*(vec3(.77,.79,.92)+.41*uWash),1.);
        return;
      }
      // Cross the wrap with finer bedding visible on the flanks and soffit.
      vec2 detail=(vec2(36.,354.)+abs(fract(grain)-.5)*vec2(294.,380.))/vec2(2172.,724.);
      float grit=texture2D(uShore,vec2(detail.x,1.-detail.y)).r;
      vec3 c=texel.rgb*(.78+.87*grit);
      float slope=dot(c,vec3(.68,.2,.12));
      gl_FragColor=vec4(v.z*(c*vec3(.72,.76,.86)+uWash*(.035+slope*.52)),1.);
    }`,
    })
  );
  arch.name = 'Echo Arch';
  scene.add(arch);
  const relief = new THREE.TextureLoader().load('assets/textures/pinaleno.webp');
  const range = new THREE.Mesh(
    mountainGeometry(),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      uniforms: { uWash: wash, uRelief: { value: relief } },
      vertexShader: `uniform vec3 uWash; varying vec3 tint; varying vec2 st;
    void main(){
      st=uv;
      float silver=smoothstep(.48,.88,color.r);
      tint=color+uWash*(color.r*.43+silver*.9);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader: `uniform sampler2D uRelief;uniform vec3 uWash;varying vec3 tint;varying vec2 st;
      void main(){
        vec3 rgb = texture2D(uRelief,st).rgb;
        rgb=mix(vec3(.117,.114,.215),rgb,smoothstep(.22,.79,st.y));
        gl_FragColor=vec4(st.x<0. ? tint : rgb*(vec3(.64,.74,.93)+.46*uWash),1.);
      }`,
    })
  );
  range.name = 'Pinaleño ridge';
  scene.add(range);
  return { map, wash };
}
