import * as T from 'three';
import { mulberry32 } from './utils.js';
import { CELL } from './particles.js';

// A continuous double-sided interior, including the rear hatch, in one draw.
// The seat stays level even as the rocket rolls over into its gravity turn.
export function createCabin() {
  const root = new T.Group();
  root.name = 'Stardust 07 • flight deck';
  root.visible = false;
  const xyz = [],
    colors = [],
    c = new T.Color();
  const black = 0x08101b,
    teal = 0x14323b,
    brass = 0xbc7442,
    cream = 0xffd199,
    ice = 0x46ffed,
    gold = 0xffb73f;
  function triangle(a, b, d, h) {
    xyz.push(...a, ...b, ...d);
    c.set(h);
    // A baked warm key from port and a cool falloff toward the footwell.
    for (const [x, y, z] of [a, b, d]) {
      const hot = Math.exp(-((x + 0.78) ** 2 + (y - 2.8) ** 2) * 0.58);
      const shade = Math.min(1, 0.34 + y * 0.13 + 0.12 * Math.cos(x * 4) + 0.44 * hot);
      if (h === gold || h === ice || h === cream || z < -2) colors.push(c.r, c.g, c.b);
      else colors.push(c.r * shade, c.g * (shade + 0.04), c.b * (shade + 0.14));
    }
  }
  function quad(a, b, d, e, h) {
    triangle(a, b, d, h);
    triangle(a, d, e, h);
  }
  function plate(x, y, z, w, h, hue) {
    quad([x - w, y - h, z], [x + w, y - h, z], [x + w, y + h, z], [x - w, y + h, z], hue);
  }
  // Ring of rounded rectangles, from the outside skin to the instrument hood.
  function loop(w, h, r, z) {
    const path = [];
    for (let j = 0; j < 4; j++)
      for (let i = 0; i <= 6; i++) {
        const a = ((j + i / 6) * Math.PI) / 2;
        path.push([
          (j === 0 || j === 3 ? w - r : r - w) + r * Math.cos(a),
          1.89 + (j < 2 ? h - r : r - h) + r * Math.sin(a),
          z,
        ]);
      }
    return path;
  }
  function bridge(a, b, color) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      quad(a[i], a[j], b[j], b[i], color);
    }
  }
  let rim = loop(1.61, 0.76, 0.39, -1.69);
  for (const [w, h, r, z, tint] of [
    [1.63, 0.78, 0.41, -1.63, cream],
    [1.69, 0.84, 0.47, -1.57, 0x794026],
    [1.72, 0.87, 0.5, -1.54, black],
    [1.73, 0.88, 0.51, -1.53, gold],
    [1.75, 0.9, 0.53, -1.52, 0x99522a],
    [1.88, 1.03, 0.66, -1.49, 0xedb37a],
    [1.89, 1.04, 0.67, -1.48, cream],
    [1.92, 1.07, 0.7, -1.47, brass],
    [1.95, 1.1, 0.72, -1.48, black],
    [2.1, 1.89, 0, -1.45, teal],
  ]) {
    const next = loop(w, h, r, z);
    bridge(rim, next, tint);
    rim = next;
  }
  bridge(rim, loop(2.1, 1.89, 0, 1.55), 0x112332);
  plate(0, 1.89, 1.55, 2.1, 1.89, black);
  plate(0, 1.25, 1.54, 0.85, 1.25, brass);
  plate(0, 1.25, 1.53, 0.82, 1.24, teal);
  plate(0, 1.25, 1.52, 0.012, 1.24, black);
  function wheel(x, y, z, r, color, n = 24) {
    const at = (a) => [x + r * Math.cos(a), y + r * Math.sin(a), z];
    for (let i = 0; i < n; i++) triangle([x, y, z], at((i * 2 * Math.PI) / n), at(((i + 1) * 2 * Math.PI) / n), color);
  }
  for (const [x, y, z] of loop(1.815, 0.96, 0.59, -1.5)) {
    wheel(x, y, z, 0.022, black, 6);
    wheel(x, y, z + 0.005, 0.012, cream, 6);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const z = i * 0.62 - 1.05;
      quad([2.09 * s, 0, z], [2.09 * s, 0, z + 0.09], [2.09 * s, 3.77, z + 0.09], [2.09 * s, 3.77, z], 0x2c4750);
      quad([2.08 * s, 2.4, z], [2.08 * s, 2.4, z + 0.37], [2.08 * s, 2.43, z + 0.37], [2.08 * s, 2.43, z], gold);
    }
    for (let i = 0; i < 6; i++) plate(s * (1.12 + i * 0.14), 1.65, 1.53, 0.045, 0.53, teal);
    wheel(s * 0.4, 1.84, 1.5, 0.28, brass);
    wheel(s * 0.4, 1.84, 1.49, 0.25, black);
    plate(s * 0.4, 1.1, 1.45, 0.15, 0.022, cream);
    plate(s * 1.41, 2.31, 1.42, 0.35, 0.015, ice);
    for (let i = 0; i < 6; i++) wheel(s * (0.15 + i * 0.234), 0.925, -1.49, 0.019, black, 6);
  }
  // Recessed, backlit instruments on a sloped coaming.
  quad([-1.46, 1.055, -1.45], [1.46, 1.055, -1.45], [1.46, 1.02, -1.19], [-1.46, 1.02, -1.19], brass);
  plate(0, 0.5, -1.19, 1.46, 0.52, 0x10232a);
  plate(0, 1.016, -1.18, 1.45, 0.007, cream);
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.37,
      y = 0.829,
      h = i % 2 ? ice : gold;
    for (const [r, z, hue] of [
      [0.166, -1.18, black],
      [0.152, -1.175, brass],
      [0.14, -1.17, cream],
      [0.133, -1.165, black],
    ])
      wheel(x, y, z, r, hue);
    for (let j = 0; j <= 24; j++) {
      const a = ((j / 24) * 1.32 - 0.16) * Math.PI;
      const mark = (r, t) => [x + r * Math.cos(t), y + r * Math.sin(t), -1.16];
      const r = j % 4 ? 0.103 : 0.087;
      quad(mark(0.12, a), mark(0.12, a + 0.034), mark(r, a + 0.034), mark(r, a), h);
    }
    wheel(x, y, -1.14, 0.017, cream, 10);
    for (let k = 0; k < 3; k++) plate(x - 0.034 + k * 0.034, y - 0.064, -1.155, 0.012, 0.007, h);
  }
  for (let j = -2; j <= 2; j++) {
    wheel(j * 0.63, 2.856, -1.489, 0.024, black, 6);
    wheel(j * 0.63, 2.856, -1.48, 0.014, brass, 6);
  }
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 0.37;
    wheel(x, 0.93, -1.163, 0.038, brass, 10);
    wheel(x, 0.93, -1.16, 0.03, black, 10);
    wheel(x, 0.93, -1.15, 0.019, i === 1 || i === 4 ? ice : gold, 10);
    wheel(x - 0.005, 0.935, -1.142, 0.008, cream, 6);
    for (let j = 0; j < 4; j++) plate(x, 0.79 - j * 0.023, -1.163, 0.022, 0.004, black);
  }
  // The wing is outside the glass, with real parallax for each eye.
  const tip = [2.87, 1.32, -4.16],
    rootEdge = [5.46, -1.02, -3.23];
  triangle(tip, rootEdge, [4.73, -0.54, -5.08], 0xa52623);
  triangle(tip, [4.73, -0.54, -5.08], [4.33, -0.55, -4.99], cream);
  triangle(tip, [4.33, -0.55, -4.99], [3.9, -0.61, -4.88], 0x7a3020);
  wheel(...tip, 0.062, 0xf43a21, 12);
  wheel(tip[0], tip[1], tip[2] + 0.01, 0.025, 0xffead9, 8);
  // Append the needles together so we can update their positions with
  // one 252-byte upload while keeping the entire cockpit in a single draw.
  const needleStart = xyz.length / 3;
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.37;
    triangle([x, 0.829, -1.15], [x, 0.829, -1.15], [x, 0.939, -1.15], i % 2 ? ice : gold);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  root.add(
    new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true, fog: false, toneMapped: false })),
  );
  const map = new T.TextureLoader().load('assets/textures/limb.webp');
  map.colorSpace = T.SRGBColorSpace;
  map.repeat.x = -1;
  map.offset.x = 1;
  // A player at the glass can look almost straight up or down. Wrap
  // the panorama past both sides of the window and close both poles.
  // Keep the same horizon at eye level, using most of the texture detail
  // near the horizon and progressively less toward the poles.
  const radius = 193, eyeY = 1.65;
  const dome = new T.SphereGeometry(radius, 48, 12, Math.PI - .14, Math.PI + .28);
  const { position, uv } = dome.attributes;
  const horizon = .56;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / radius;
    uv.setY(i, horizon + y * (y < 0 ? horizon : 1 - horizon));
  }
  const earth = new T.Mesh(
    dome,
    new T.MeshBasicMaterial({
      map,
      side: T.BackSide,
      fog: false,
      toneMapped: false,
      transparent: true,
      depthWrite: false,
    }),
  );
  earth.position.y = eyeY;
  earth.renderOrder = -5;
  root.add(earth);
  // A sparse field of distant beacons, restricted to the upper sky.
  const rnd = mulberry32(782);
  const stars = [],
    tint = [];
  for (let i = 0; i < 820; i++) {
    const a = (rnd() - .5) * Math.PI;
    const y = rnd() * 1.1 - .1, r = 149 * Math.sqrt(1 - y * y);
    stars.push(r * Math.sin(a), 149 * y, -r * Math.cos(a));
    const b = 0.14 + 0.85 * rnd() ** 3;
    tint.push(b * 0.78, b * 0.85, b);
  }
  const sky = new T.BufferGeometry();
  sky.setAttribute('position', new T.Float32BufferAttribute(stars, 3));
  sky.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  const field = new T.Points(
    sky,
    new T.PointsMaterial({
      size: 0.55,
      vertexColors: true,
      fog: false,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  field.renderOrder = -4;
  earth.add(field);
  const positions = g.attributes.position;
  function needle(i, value) {
    const x = (i - 3) * 0.37, first = needleStart + 3 * i;
    const a = Math.PI * (1.16 - Math.min(1, Math.max(0, value)) * 1.32);
    const s = Math.sin(a), c = Math.cos(a);
    positions.setXY(first, x - s * 0.011, 0.829 + c * 0.011);
    positions.setXY(first + 1, x + s * 0.011, 0.829 - c * 0.011);
    positions.setXY(first + 2, x + c * 0.11, 0.829 + s * 0.11);
  }
  function instruments(site, height) {
    needle(0, site.frost);
    needle(1, site.throttle);
    needle(2, height);
    needle(3, (site.flight?.v ?? 0) / 250);
    needle(4, site.back ? site.back.y / 1500 : height);
    needle(5, site.open);
    needle(6, site.rumble);
    positions.clearUpdateRanges();
    positions.addUpdateRange(needleStart * 3, 63);
    positions.needsUpdate = true;
  }
  return { root, earth, field, instruments };
}

// Orient the shells once at release. All subsequent drag, falling embers and
// trailing light run on the shared GPU pools, including when the player turns.
export function releasePayload(site, center, eye, scale) {
  const { pool, fw, audio, payload, time } = site;
  const normal = eye.clone().sub(center).normalize();
  const right = new T.Vector3(normal.z, 0, -normal.x).normalize();
  const up = normal.clone().cross(right);
  const vel = new T.Vector3(),
    color = new T.Color(),
    white = new T.Color(0xffedcf);
  const n = 192,
    drag = 1.31,
    g = 0.2 * scale;
  const hue = [0xff334c, 0x26e6dd, 0xffbb66][payload];
  fw.flashes.flash(center, hue, 3600 * scale, 0.8, 0);
  audio.play('boomBig', center, {
    gain: 3,
    rate: 0.85,
    refDistance: 80 * scale,
    send: 0.72,
    delayBySound: true,
    priority: 24,
  });
  for (let j = 0; j < n; j++) {
    const a = (j * 2 * Math.PI) / (n / 2),
      s = Math.sin(a),
      c = Math.cos(a);
    let x,
      y,
      z = 0,
      delay = 0;
    if (payload === 0) {
      const r = j < 96 ? 1 : 0.9;
      x = s * s * s * r;
      y = ((13 * c - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2) * r) / 16;
      z = 0.07 * Math.sin(a * 5);
      color.set(j < 96 ? 0xff1936 : 0xff887d);
      delay = (j < 96 ? 0 : 0.32) + 0.13 * Math.abs(s);
    } else if (payload === 1) {
      if (j < 96) {
        x = c * 1.28 - s * 0.091;
        y = c * 0.36 + s * 0.31;
        z = s * 0.68;
        color.set(j % 3 ? 0x17ffe4 : 0x52c7ff);
        delay = 0.28;
      } else {
        y = ((j - 144) * 0.62) / 48;
        const r = Math.sqrt(0.62 * 0.62 - y * y);
        x = r * Math.cos(j * 2.4);
        z = r * Math.sin(j * 2.4);
        color.set(j % 4 ? 0xff365c : 0xffb780);
      }
    } else {
      const r = (j < 96 ? 1 : 0.77) * (0.91 + 0.09 * Math.abs(Math.cos(a * 4)));
      x = c * r;
      y = s * r;
      z = 0.25 * Math.sin(4 * a);
      color.setHSL((j % 96) / 96, 0.99, 0.5);
      delay = (j < 96 ? 0 : 0.21) + 0.12 * Math.abs(s);
    }
    vel
      .copy(right)
      .multiplyScalar(x)
      .addScaledVector(up, y)
      .addScaledVector(normal, z)
      .multiplyScalar(38 * scale);
    const jitter = payload === 1 && j < 96 ? 0.022 : 0.073;
    vel.multiplyScalar(1 + jitter * (2 * Math.random() - 1));
    const birth = time + delay + 0.058 * Math.random(),
      life = 2.77 + Math.random() * 0.88;
    const accent = color.clone().lerp(white, 0.16);
    pool.trails.add(
      center,
      vel.x,
      vel.y,
      vel.z,
      birth,
      life,
      color,
      accent,
      payload === 1 && j < 96 ? 0.31 : 0.79,
      2.85,
      drag,
      g,
      0,
    );
    let k = 0;
    pool.spawn(17, (i) => {
      const tip = k++ === 0;
      const t = tip ? 0 : 0.12 + Math.random() * 2.15;
      const f = -Math.expm1(-drag * t) / drag,
        b = tip ? 4 : 2.6;
      const tint = tip || k % 6 ? color : white;
      pool.set(
        i,
        center.x + vel.x * f,
        center.y + vel.y * f - (9.81 * g * (t - f)) / drag,
        center.z + vel.z * f,
        tip ? vel.x : Math.random() * 3 - 1.5,
        tip ? vel.y : Math.random() * 2 - 1.3,
        tip ? vel.z : Math.random() * 3 - 1.5,
        tint.r * b,
        tint.g * b,
        tint.b * b,
        birth + t,
        tip ? life : 0.48 + Math.random() * 0.8,
        (tip ? 2.38 : k % 4 ? 1.14 : 1.85) * scale,
        g,
        drag,
        tip ? 0 : 13,
        CELL.GLOW,
        0,
      );
    });
  }
}
