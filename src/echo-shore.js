import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32, smoothstep } from './utils.js';

// The arch is a closed loop of cross-sections with two buried ends. Each pair
// traces corresponding points on the outside and inside of the sandstone in
// the 2172 x 724 atlas. The back, soffit and rim all have physical depth.
const sections = [
  [19, 637, 333, 637, 11],
  [18, 582, 296, 582, 10],
  [17, 525, 262, 520, 9],
  [18, 473, 238, 465, 8],
  [18, 394, 229, 417, 7],
  [18, 310, 246, 391, 6.8],
  [18, 236, 267, 369, 6],
  [18, 128, 293, 349, 5.8],
  [44, 57, 324, 336, 6],
  [125, 58, 367, 321, 6.6],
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
  [827, 637, 585, 637, 9.6],
];
export const ARCH = { x: -44, z: -57, yaw: 0.52, scale: 0.076 };
const cs = Math.cos(ARCH.yaw),
  sn = Math.sin(ARCH.yaw);
const feet = [-18.8, 21.8].map((u, i) => ({
  x: ARCH.x + cs * u,
  z: ARCH.z - sn * u,
  radius: i ? 10.5 : 12.7,
}));

// Use the same two rock footprints for walking, teleport and water contacts.
export function clearArch(x, z, rig) {
  for (const foot of feet) {
    const dx = x - foot.x,
      dz = z - foot.z,
      r = Math.hypot(dx, dz);
    if (r < foot.radius) {
      if (rig) {
        rig.position.x += (foot.radius - r) * (r ? dx / r : 1);
        rig.position.z += (foot.radius - r) * (r ? dz / r : 0);
      }
      return false;
    }
  }
  return true;
}

function archGeometry() {
  const random = mulberry32(615);
  const xyz = [],
    uv = [],
    shade = [],
    indices = [];
  const N = 20;
  sections.forEach(([ox, oy, ix, iy, depth], j) => {
    for (let k = 0; k < N; k++) {
      const t = (k * Math.PI * 2) / N,
        c = Math.cos(t);
      const u = 0.5 - 0.5 * c;
      const px = ox + (ix - ox) * u,
        py = oy + (iy - oy) * u;
      const z = depth * Math.sin(t) * (0.96 + 0.075 * random()) + 0.6 * Math.sin(j * 0.83);
      xyz.push((px - 422) * ARCH.scale, (623 - py) * ARCH.scale, z);
      // Keep the highlighted lip intact while the texture wraps around.
      uv.push(px / 2172, 1 - Math.min(620, py) / 724);
      shade.push(0.8 + 0.18 * Math.abs(Math.sin(t)) + 0.09 * random());
      if (j) {
        const a = j * N + k,
          b = j * N + ((k + 1) % N);
        indices.push(a - N, b - N, b, a - N, b, a);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(indices);
  g.rotateY(ARCH.yaw).translate(ARCH.x, 0, ARCH.z);
  return g;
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

export function buildEchoShore(scene, obstacles) {
  obstacles.push(...feet);
  const map = new THREE.TextureLoader().load('assets/textures/echo-arch.webp');
  map.anisotropy = 2;
  const wash = { value: new THREE.Color(0, 0, 0) };
  // Low, layered mesas between the two landmarks. They follow the outer
  // rim beyond the walkable terrain and share the arch texture.
  const rim = new THREE.PlaneGeometry(1, 1, 112, 1);
  const { position, uv } = rim.attributes;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i);
    const a = THREE.MathUtils.degToRad(u * 143 - 93);
    const d = 477 + Math.sin(u * 26) * 11;
    const s = Math.abs(u - 0.374) / 0.626;
    const end = (1 - smoothstep(0.91, 1, s)) * smoothstep(0, 0.055, u);
    const px = 850 + 980 * s;
    const top = s < 0.58 ? 128 : 260;
    // Sink the painted horizon below the dunes at the ends. Keeping
    // the vertical scale fixed avoids stretching the rock strata.
    const y = v * top - 11 - (1 - end) * top;
    position.setXYZ(i, Math.sin(a) * d, y * 0.4 - 1.5, -Math.cos(a) * d);
    uv.setXY(i, px / 2172, 1 - (622 - v * top) / 724);
  }
  // Negative shade denotes the cutout within the same stone batch.
  rim.deleteAttribute('normal');
  rim.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(uv.count).fill(-1), 1));
  const arch = new THREE.Mesh(
    mergeGeometries([archGeometry(), rim]),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uShore: { value: map }, uWash: wash },
      vertexShader: `attribute float shade; varying vec3 v;
    void main(){v=vec3(uv,shade);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D uShore;uniform vec3 uWash;varying vec3 v;
    void main(){
      vec4 texel=texture2D(uShore,v.xy);
      if(v.z<0.){
        if(texel.a<.45)discard;
        gl_FragColor=vec4(texel.rgb*(vec3(.77,.79,.92)+.41*uWash),1.);
        return;
      }
      vec3 c=texel.rgb;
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
