import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32 } from './utils.js';
import { terrainHeight } from './terrain.js';
import { COLLECTION } from './collection.js';

export function print(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
export function star(g, x, y, r, n = 5, inner = 0.44) {
  g.beginPath();
  for (let j = 0; j < n * 2; j++) {
    const a = (j * Math.PI) / n - Math.PI / 2,
      l = r * (j % 2 ? inner : 1);
    g.lineTo(x + l * Math.cos(a), y + l * Math.sin(a));
  }
  g.closePath();
  g.fill();
}
export function lettering(g, str, x, y, h, w) {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 ' + h + 'px sans-serif';
  g.fillText(str, x, y, w);
}

// The front seam is centered on the rack. Repeat the medallion on the
// reverse of round paper so it reads even if turned over in one hand.
export function wrapper(type) {
  const art = COLLECTION[type];
  const box = type === 'cake';
  const rand = mulberry32(44);
  return print(512, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, art.color);
    grad.addColorStop(0.6, art.shade);
    grad.addColorStop(1, art.color);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let i = -6; i < 14; i++) {
      g.fillStyle = art.band;
      g.beginPath();
      g.moveTo(i * 68, 0);
      g.lineTo(i * 68 + 32, 0);
      g.lineTo(i * 68 - 205, 512);
      g.lineTo(i * 68 - 237, 512);
      g.fill();
    }
    g.fillStyle = art.shade;
    g.fillRect(0, 104, w, 292);
    g.fillStyle = '#ffcc60';
    for (const y of [18, 92, 108, 378, 392, 476]) g.fillRect(0, y, w, 7);
    for (let j = 0; j < 135; j++) {
      g.fillStyle = j % 3 ? '#ffdf8a' : '#ffffef';
      star(g, rand() * 512, 121 + rand() * 250, 1.2 + rand() * 5, 4, 0.24);
    }
    for (const x of box ? [256] : [0, 256, 512]) {
      g.save();
      g.translate(x, 213);
      g.scale(box ? 1.45 : 1, 1.23);
      g.fillStyle = art.color;
      star(g, 0, 0, 80, 19, 0.6);
      g.fillStyle = '#ffcb56';
      star(g, 0, 0, 66, 12, 0.54);
      g.fillStyle = art.shade;
      g.beginPath();
      g.arc(0, 0, 39, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff6d4';
      if (type === 'rocketMed') {
        g.beginPath();
        g.arc(0, 0, 24, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#ffe79e';
        g.lineWidth = 6;
        g.beginPath();
        g.ellipse(0, 0, 54, 10, -0.4, 0, 2 * Math.PI);
        g.stroke();
      } else if (type === 'rocketGrand') {
        g.beginPath();
        g.moveTo(-24, 17);
        g.lineTo(-32, -19);
        g.lineTo(-12, -6);
        g.lineTo(0, -31);
        g.lineTo(12, -6);
        g.lineTo(32, -19);
        g.lineTo(24, 17);
        g.fill();
        g.fillRect(-24, 21, 48, 5);
      } else star(g, 0, 0, 36, type === 'rocketLarge' ? 8 : 5);
      g.restore();
      g.fillStyle = '#fff7c9';
      lettering(g, art.name.toUpperCase(), x, 340, box ? 72 : 56, box ? 409 : 167);
    }
  });
}

const brass = new THREE.MeshStandardMaterial({
  color: 0xffb948,
  metalness: 0.57,
  roughness: 0.31,
  emissive: 0x431f05,
});
const emerald = new THREE.MeshStandardMaterial({ color: 0x0c3639, roughness: 0.42, emissive: 0x031113 });
const bulb = new THREE.MeshBasicMaterial({ color: 0xffda84, toneMapped: false });
const ash = new THREE.MeshStandardMaterial({ color: 0x2c1d29, roughness: 0.82 });
function signMaterial(map, light = 0.54) {
  return new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: light,
    roughness: 0.46,
  });
}
function mesh(group, geo, mat, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

// Batch the fixed furniture by finish. Only the cloth and the items move.
export function buildStand(scene) {
  const rack = new THREE.Group();
  rack.name = 'Desert Bloom';
  rack.position.set(-2.22, terrainHeight(-2.22, -1.65), -1.65);
  rack.rotation.y = 0.68;
  scene.add(rack);
  const rand = mulberry32(647);
  const wood = new THREE.MeshStandardMaterial({
    map: print(512, 128, (g, w, h) => {
      g.fillStyle = '#875036';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 300; i++) {
        g.fillStyle = rand() > 0.4 ? '#60371d42' : '#ce8b5650';
        g.fillRect(800 * rand() - 300, rand() * h, rand() * 390, 1 + rand() * 2);
      }
    }),
    roughness: 0.55,
  });
  const batches = new Map();
  function part(m, geo, x, y, z) {
    if (!batches.has(m)) batches.set(m, []);
    batches.get(m).push(geo.translate(x, y, z));
  }
  const box = (m, x, y, z, w, h, d) => part(m, new THREE.BoxGeometry(w, h, d), x, y, z);
  const post = (m, x, y, z, r, h) => part(m, new THREE.CylinderGeometry(r, r, h, 16), x, y, z);
  const bead = (m, x, y, z, r) => part(m, new THREE.SphereGeometry(r, 12, 8), x, y, z);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const x = side * 0.89,
        z = 0.06 + end * 0.3;
      box(wood, x, 0.32, z, 0.093, 0.72, 0.09);
      box(brass, x, 0.045, z, 0.107, 0.074, 0.105);
      box(brass, x, 0.47, z, 0.106, 0.04, 0.104);
    }
    box(wood, side * 0.89, 0.22, 0.06, 0.06, 0.09, 0.68);
    box(wood, 0, 0.24, side * 0.3 + 0.06, 1.81, 0.075, 0.055);
  }
  box(emerald, 0, 0.595, 0.05, 1.98, 0.31, 0.79);
  box(wood, 0, 0.75, 0.06, 2.02, 0.067, 0.83);
  box(wood, 0, 0.9, -0.127, 2, 0.27, 0.408);
  box(emerald, 0, 1.039, -0.127, 2.025, 0.035, 0.428);
  for (const y of [0.45, 0.694]) box(brass, 0, y, 0.454, 1.985, 0.017, 0.013);
  for (const side of [-1, 1]) {
    box(brass, side * 0.93, 0.583, 0.454, 0.051, 0.28, 0.025);
    for (const y of [0.488, 0.653]) bead(ash, side * 0.93, y, 0.468, 0.01);
  }
  const crest = print(1536, 192, (g, w, h) => {
    g.fillStyle = '#092935';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd375';
    lettering(g, 'DESERT  BLOOM', 768, 102, 126, 980);
    for (const side of [-1, 1]) {
      g.save();
      g.translate(768 + side * 624, 96);
      g.fillStyle = '#eb653b';
      star(g, 0, 0, 80, 16, 0.57);
      g.fillStyle = '#ffd784';
      star(g, 0, 0, 61, 8, 0.5);
      g.fillStyle = '#fff9c2';
      star(g, 0, 0, 46, 4, 0.35);
      for (const x of [-1, 1])
        for (let j = -1; j <= 1; j++) {
          const ww = 61 - Math.abs(j) * 20;
          g.fillRect(85 * x, 16 * j, x * ww, 5);
        }
      g.restore();
    }
  });
  mesh(rack, new THREE.PlaneGeometry(1.795, 0.217), signMaterial(crest), 0, 0.572, 0.45);
  const anchors = [],
    panels = [];
  const shadow = print(64, 64, (g) => {
    const gradient = g.createRadialGradient(32, 32, 5, 32, 32, 32);
    gradient.addColorStop(0, '#000000de');
    gradient.addColorStop(1, '#00000000');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 64, 64);
  });
  const shade = new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false });
  const types = Object.keys(COLLECTION);
  for (const back of [true, false]) {
    const names = back ? types.slice(0, 5) : types.slice(5);
    const y = back ? 1.057 : 0.785,
      z = back ? -0.119 : 0.286;
    const labels = print(1536, 96, (g, w, h) => {
      g.fillStyle = '#121c2a';
      g.fillRect(0, 0, w, h);
      names.forEach((type, i) => {
        const a = COLLECTION[type],
          x = ((i + 0.5) * w) / names.length;
        g.fillStyle = a.color;
        g.fillRect(x - 96, 81, 192, 7);
        g.fillStyle = '#fff2c5';
        lettering(g, a.name.toUpperCase(), x, 47, 54, 245);
        if (i) {
          g.fillStyle = '#efa64d';
          star(g, (i * w) / names.length, 48, 11, 4);
        }
      });
    });
    const panel = mesh(
      rack,
      new THREE.PlaneGeometry(1.96, back ? 0.118 : 0.104),
      signMaterial(labels, 0.75),
      0,
      y - 0.041,
      back ? 0.096 : 0.51
    );
    panel.rotation.x = -0.42;
    panel.userData.first = anchors.length;
    panel.userData.count = names.length;
    panels.push(panel);
    for (const side of [-1, 1])
      box(brass, 0, y - 0.04 + side * 0.055, panel.position.z - side * 0.023, 1.99, 0.008, 0.012);
    names.forEach((type, i) => {
      const x = ((i + 0.5) / names.length - 0.5) * 1.96 - (type === 'candle' ? 0.149 : 0);
      const matGlow = new THREE.MeshBasicMaterial({ color: 0xffc650, toneMapped: false });
      const ring = mesh(
        rack,
        new THREE.TorusGeometry(back ? 0.078 : 0.142, 0.008, 6, 32),
        matGlow,
        x,
        y + 0.019,
        z
      );
      ring.rotation.x = Math.PI / 2;
      ring.visible = false;
      const width = type === 'candle' ? 0.114 : back ? 0.117 : 0.195;
      part(shade, new THREE.PlaneGeometry(width * 2, width * 1.82).rotateX(-Math.PI / 2), x, y + 0.004, z);
      const tag = mesh(
        rack,
        new THREE.PlaneGeometry(1.87 / names.length, 0.011),
        matGlow,
        ((i + 0.5) / names.length - 0.5) * 1.96,
        y - 0.089,
        panel.position.z + 0.036
      );
      tag.visible = false;
      const anchor = new THREE.Object3D();
      anchor.name = type;
      anchor.userData.select = (on) => {
        ring.visible = tag.visible = on;
      };
      const depth =
        { rocketSmall: 0.077, rocketMed: 0.14, rocketGrand: 0.335, rocketLarge: 0.24, pinwheel: 0.35 }[
          type
        ] ?? 0;
      anchor.position.set(x, y - depth, z);
      anchor.rotation.z = back ? -x * 0.092 : 0;
      rack.add(anchor);
      anchors.push(anchor);
      const r = back ? 0.062 : type === 'candle' ? 0.052 : 0.148;
      post(brass, x, y, z, r + 0.009, 0.017);
      post(ash, x, y + 0.009, z, r, 0.013);
      if (!back) anchor.position.y += 0.016;
      if (type === 'belt') {
        anchor.rotation.x = 0.64;
        anchor.position.y += 0.052;
      }
    });
  }
  // A warm row of inset lamps and a lantern on the left post.
  for (let i = -9; i <= 9; i++) {
    post(brass, i * 0.106, 1.068, -0.294, 0.024, 0.026);
    bead(bulb, i * 0.106, 1.096, -0.294, 0.02);
  }
  const halo = print(64, 64, (g) => {
    const gradient = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    gradient.addColorStop(0, '#ffe695ce');
    gradient.addColorStop(0.33, '#ffa4324c');
    gradient.addColorStop(1, '#ff850000');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 64, 64);
  });
  const glints = new THREE.MeshBasicMaterial({
    map: halo,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = -9; i <= 9; i++) part(glints, new THREE.PlaneGeometry(0.16, 0.16), i * 0.106, 1.096, -0.268);
  const lx = -1.105;
  part(glints, new THREE.PlaneGeometry(0.67, 0.67), lx, 1.574, 0.38);
  post(wood, lx, 0.73, 0.28, 0.043, 1.48);
  post(brass, lx, 1.35, 0.28, 0.056, 0.108);
  post(ash, lx, 1.453, 0.28, 0.118, 0.06);
  post(bulb, lx, 1.587, 0.28, 0.078, 0.21);
  for (let j = 0; j < 6; j++) {
    post(
      brass,
      lx + Math.sin((j * Math.PI) / 3) * 0.085,
      1.58,
      0.28 + Math.cos((j * Math.PI) / 3) * 0.085,
      0.007,
      0.232
    );
  }
  part(brass, new THREE.CylinderGeometry(0.045, 0.132, 0.082, 16), lx, 1.73, 0.28);
  bead(brass, lx, 1.8, 0.28, 0.038);
  const lamp = new THREE.PointLight(0xffc074, 2, 0, 1.8);
  lamp.position.copy(rack.localToWorld(new THREE.Vector3(lx + 0.15, 1.57, 0.46)));
  scene.add(lamp);
  // Rack for the hand torch.
  post(wood, 1.09, 0.32, 0.39, 0.054, 0.67);
  post(brass, 1.09, 0.654, 0.39, 0.068, 0.054);
  post(ash, 1.09, 0.682, 0.39, 0.046, 0.009);
  const torchHome = rack.localToWorld(new THREE.Vector3(1.09, 0.683, 0.39));
  const pole = 1.97;
  post(ash, pole, 1.024, 0.69, 0.027, 2.06);
  for (const y of [0.08, 0.83, 1.48, 1.94, 2.05]) post(brass, pole, y, 0.69, 0.043, 0.056);
  bead(bulb, pole, 2.113, 0.69, 0.059);
  const flagArt = print(768, 384, (g, w, h) => {
    g.fillStyle = '#d01231';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffca67';
    for (const y of [16, 356]) g.fillRect(0, y, w, 11);
    g.fillRect(18, 0, 8, h);
    g.fillStyle = '#fff7dc';
    lettering(g, 'EXIT', 340, 204, 210, 510);
  });
  const cloth = new THREE.PlaneGeometry(0.75, 0.399, 28, 4);
  const board = mesh(rack, cloth, signMaterial(flagArt, 1.28), pole + 0.2, 1.71, 1.01);
  board.name = 'Exit flag';
  board.rotation.y = -1.03;
  board.material.side = THREE.DoubleSide;
  board.material.onBeforeCompile = (shader) => {
    for (const [chunk, uv] of [
      ['map_fragment', 'vMapUv'],
      ['emissivemap_fragment', 'vEmissiveMapUv'],
    ]) {
      const facing = '(gl_FrontFacing ? ' + uv + ' : vec2(1.0 - ' + uv + '.x,' + uv + '.y))';
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <' + chunk + '>',
        THREE.ShaderChunk[chunk].replaceAll(uv, facing)
      );
    }
  };
  const v = cloth.attributes.position;
  const rest = v.array.slice();
  function update(time) {
    for (let i = 0; i < v.count; i++) {
      const u = cloth.attributes.uv.getX(i),
        f = u * 8 - time * 3;
      const y = rest[3 * i + 1];
      v.setXYZ(
        i,
        rest[3 * i] - Math.max(0, 1 - Math.abs(y) * 5) * 0.127 * Math.pow(u, 8),
        y + u * (0.021 * Math.sin(f) - 0.038),
        u * (0.048 * Math.sin(f + 2 * y) + 0.013 * Math.sin(2 * f))
      );
    }
    v.needsUpdate = true;
    cloth.computeVertexNormals();
    lamp.intensity = 1.48 + Math.sin(9 * time) * 0.08;
  }
  for (const [m, geos] of batches) {
    const batch = mesh(rack, mergeGeometries(geos), m, 0, 0, 0);
    batch.castShadow = batch.receiveShadow = !m.transparent && m !== bulb;
    for (const geo of geos) geo.dispose();
  }
  const poleBase = rack.localToWorld(new THREE.Vector3(pole, 0, 0.69));
  return { rack, anchors, panels, torchHome, board, poleBase, lamp, update };
}
