// A still life at the edge of the lake. These close-up models are for the
// title camera only. The real crate and its inventory stay at camp.
import * as THREE from 'three';
import { mulberry32 } from './utils.js';

function texture(paint) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  paint(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function wrapper(color, stripe) {
  return texture((g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#fff1cc';
    if (stripe) {
      for (let y = -420; y < 512; y += 114) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(512, y + 342);
        g.lineTo(512, y + 388);
        g.lineTo(0, y + 46);
        g.fill();
      }
    } else {
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          g.beginPath();
          for (let k = 0; k < 10; k++) {
            const a = (k * Math.PI) / 5,
              r = k % 2 ? 16 : 38;
            g.lineTo(x * 128 + (y % 2) * 64 + r * Math.sin(a), 114 + y * 96 - r * Math.cos(a));
          }
          g.fill();
        }
    }
    for (const y of [0, 456]) {
      g.fillStyle = '#19212b';
      g.fillRect(0, y, 512, 56);
      g.fillStyle = '#ffb147';
      g.fillRect(0, y + 7, 512, 6);
      g.fillRect(0, y + 24, 512, 22);
    }
  });
}

function makeKit() {
  const group = new THREE.Group();
  const random = mulberry32(1183);
  const paint = (color, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.38 });
  const iron = paint(0x342829, 0.45),
    bronze = paint(0xba722c, 0.55);
  const red = paint(0xc42017, 0.22),
    blue = paint(0x184286, 0.2);
  const wood = new THREE.MeshStandardMaterial({
    roughness: 0.84,
    map: texture((g) => {
      g.fillStyle = '#9e5026';
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 1700; i++) {
        g.fillStyle = random() < 0.5 ? '#210c0633' : '#ffb65c1c';
        g.fillRect(random() * 740 - 220, random() * 512, random() * 260, random() * 9);
      }
    }),
  });
  function mesh(parent, geometry, material, x, y, z) {
    const obj = new THREE.Mesh(geometry, material);
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  const box = (parent, m, x, y, z, w, h, d) => mesh(parent, new THREE.BoxGeometry(w, h, d), m, x, y, z);
  const cyl = (parent, m, x, y, z, r, h, r2 = r) =>
    mesh(parent, new THREE.CylinderGeometry(r, r2, h, 32), m, x, y, z);

  const crate = new THREE.Group();
  group.add(crate);
  crate.rotation.y = -0.29;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      box(crate, wood, 0, 0.061 + i * 0.119, side * 0.25, 0.86, 0.115, 0.045);
      box(crate, wood, side * 0.41, 0.061 + i * 0.119, 0, 0.045, 0.115, 0.46);
    }
    box(crate, iron, side * 0.36, 0.24, 0.277, 0.063, 0.48, 0.015);
    for (const y of [0.07, 0.407])
      mesh(crate, new THREE.SphereGeometry(0.014, 10, 8), bronze, side * 0.36, y, 0.283);
  }
  box(crate, iron, 0, 0.365, 0, 0.79, 0.04, 0.46);
  const papers = [
    new THREE.MeshStandardMaterial({ map: wrapper('#cc1b11', true) }),
    new THREE.MeshStandardMaterial({ map: wrapper('#153878', false) }),
  ];
  for (const [x, z, y, angle, k, s] of [
    [-0.24, -0.1, 0.89, 0.32, 0, 0.86],
    [-0.05, 0.04, 1.04, 0.11, 1, 1.05],
    [0.22, -0.08, 0.96, -0.26, 0, 1],
    [0.22, 0.1, 0.75, -0.42, 1, 0.78],
    [-0.22, 0.12, 0.72, 0.32, 0, 0.66],
  ]) {
    const stick = new THREE.Group();
    crate.add(stick);
    stick.position.set(x, 0.41, z);
    stick.rotation.z = angle;
    const h = y - 0.41;
    cyl(stick, wood, 0, h / 2, 0, 0.012, h);
    cyl(stick, papers[k], 0, h, 0, 0.085 * s, 0.36 * s);
    cyl(stick, bronze, 0, h + 0.18 * s, 0, 0.117 * s, 0.018);
    cyl(stick, k ? blue : red, 0, h + 0.297 * s, 0, 0.002, 0.232 * s, 0.12 * s);
    cyl(stick, bronze, 0, h + 0.2 * s, 0, 0.105 * s, 0.016, 0.114 * s);
    const fuse = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, h - 0.18 * s, 0),
      new THREE.Vector3(-0.06, h - 0.21 * s, 0.03),
      new THREE.Vector3(-0.07, h - 0.27 * s, 0.07),
    ]);
    mesh(stick, new THREE.TubeGeometry(fuse, 10, 0.005, 6), paint(0x486337), 0, 0, 0);
  }
  const lamp = new THREE.Group();
  group.add(lamp);
  lamp.position.set(-0.68, 0, 0.02);
  cyl(lamp, iron, 0, 0.065, 0, 0.115, 0.13, 0.156);
  cyl(lamp, bronze, 0, 0.122, 0, 0.14, 0.023);
  cyl(lamp, iron, 0, 0.41, 0, 0.074, 0.1, 0.158);
  cyl(lamp, bronze, 0, 0.367, 0, 0.161, 0.014);
  cyl(lamp, iron, 0, 0.482, 0, 0.06, 0.06);
  const glass = new THREE.MeshBasicMaterial({ color: 0xffd48a, toneMapped: false });
  cyl(lamp, glass, 0, 0.246, 0, 0.084, 0.225, 0.104);
  for (const side of [-1, 1]) {
    cyl(lamp, iron, side * 0.115, 0.25, 0, 0.013, 0.3);
    box(lamp, iron, 0, 0.25, 0.104, 0.008, 0.3, 0.009).rotation.z = side * 0.69;
  }
  mesh(lamp, new THREE.TorusGeometry(0.14, 0.007, 8, 36, Math.PI), iron, 0, 0.398, 0);
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture((g) => {
        const grad = g.createRadialGradient(256, 256, 0, 256, 256, 256);
        grad.addColorStop(0, '#ffed8a');
        grad.addColorStop(0.23, '#ff891ea8');
        grad.addColorStop(0.55, '#ff6b102c');
        grad.addColorStop(1, '#ff530000');
        g.fillStyle = grad;
        g.fillRect(0, 0, 512, 512);
      }),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  halo.position.set(-0.09, 0.25, 0.22);
  halo.scale.setScalar(1.24);
  lamp.add(halo);
  return group;
}

// Color and scale are composed around the title's negative space. Seed
// mid-bloom, then fire the rest of the sequence from the shore.
const blooms = [
  [0.695, 0.315, 'chrys', 1.03, 0xffb249, 0xffedd1, 1.57],
  [0.864, 0.392, 'peony', 0.65, 0xff175c, 0xff6290, 1.02],
  [0.526, 0.439, 'dahlia', 0.56, 0x13d6f9, 0x76ffdf, 0.91],
];

export function titleScene({ scene, player, camera, fireworks: fw, world }) {
  const kit = makeKit();
  kit.visible = false;
  scene.add(kit);
  const home = world.lanternLight.position.clone();
  let elapsed, next, step, pending;
  function layout() {
    const portrait = camera.aspect < 0.88;
    camera.fov = portrait ? 70 : 57;
    camera.position.set(0, portrait ? 1.04 : 0.84, 0);
    camera.rotation.set(portrait ? 0.34 : 0.18, 0, 0);
    camera.updateProjectionMatrix();
    player.position.set(5, 0, -1.7);
    player.rotation.set(0, -0.09, 0);
    player.updateMatrixWorld();
    const x = (1.74 * camera.aspect) / 1.6;
    kit.position.set(x, 0, -2.88).applyQuaternion(player.quaternion).add(player.position);
    kit.rotation.y = player.rotation.y;
    kit.scale.setScalar(0.92);
    kit.visible = !portrait;
    if (!portrait) {
      world.lanternLight.position.set(-0.625, 0.3, 0.14).applyQuaternion(kit.quaternion).add(kit.position);
    } else world.lanternLight.position.copy(home);
  }
  function shell(id, opening) {
    const [x, y, pattern, size, a, b, offset] = blooms[id];
    const portrait = camera.aspect < 0.88;
    const dir = new THREE.Vector3(
      (portrait ? [0.51, 0.83, 0.21][id] : x) * 2 - 1,
      1 - 2 * (portrait ? [0.218, 0.32, 0.34][id] : y),
      0.5
    )
      .unproject(camera)
      .sub(camera.getWorldPosition(new THREE.Vector3()))
      .normalize();
    const pos = camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, portrait ? 149 : 112);
    const palette = { a, b };
    const spec = { pattern, palette, size, sound: null, previewAge: opening ? offset : 0 };
    if (opening) return fw.burst(pos, spec);
    const pad = new THREE.Vector3(pos.x, 0.14, pos.z);
    const life = 1.28;
    const k = (1 - Math.exp(-0.35 * life)) / 0.35;
    const velocity = new THREE.Vector3(0, (pos.y - pad.y + (8.829 * (life - k)) / 0.35) / k, 0);
    fw._spawnComet(pad, velocity, new THREE.Color(a), 1.3, { gravity: 0.9, drag: 0.35, life });
    pending = { pos, spec, at: elapsed + life };
  }
  return {
    layout,
    enter() {
      layout();
      world.detonator.wire.visible = false;
      elapsed = 0;
      next = 0.6;
      step = 0;
      pending = null;
      for (const i of [0, 1, 2]) shell(i, true);
    },
    leave() {
      kit.visible = false;
      world.detonator.wire.visible = true;
      fw.clearSky();
      world.lanternLight.position.copy(home);
    },
    update(dt) {
      elapsed += dt;
      world.lanternLight.intensity = 1.7 + Math.sin(elapsed * 13) * 0.07;
      if (pending && elapsed >= pending.at) {
        fw.burst(pending.pos, pending.spec);
        pending = null;
      }
      if (elapsed >= next) {
        shell([0, 2, 1][step++ % 3], false);
        next = elapsed + 1.3;
      }
    },
  };
}
