// Bloom has its own ten-second score. Everything leaves the moving cone in
// its local frame and stays on a world-space trajectory once airborne.
import * as THREE from 'three';
import { randRange, clamp } from './utils.js';
import { CELL } from './particles.js';
import { WIND } from './wind.js';

const colors = [0xff195e, 0xffb033, 0x04f3d0, 0x5a66ff, 0xf323ff].map((x) => new THREE.Color(x));
const white = new THREE.Color(0xffebbd);
const v = new THREE.Vector3(),
  pos = new THREE.Vector3(),
  apex = new THREE.Vector3();
const orientation = new THREE.Quaternion();
const tau = 2 * Math.PI;
const beats = [0.25, 0.42, 0.56, 0.67, 0.76, 0.83, 0.89, 0.935];

// Satellite stars light up at the tips of the colored fountains. Their
// delayed births live in the same GPU pool as the parent, with no timers.
function bouquet(fw, t, beat, ground) {
  const finale = beat === beats.length - 1;
  const branches = finale ? 12 : 5;
  const delay = finale ? 0.85 : 0.62;
  const drag = 0.84;
  const k = (1 - Math.exp(-drag * delay)) / drag;
  for (let b = 0; b < branches; b++) {
    const c = colors[(beat + b) % colors.length];
    const a = (b * tau) / branches + beat * 1.13;
    const spread = finale ? 4.1 : 3;
    v.set(
      spread * Math.cos(a),
      (finale ? 13 : 9.4) + 1.1 * Math.cos(a * 3),
      spread * Math.sin(a)
    ).applyQuaternion(orientation);
    apex.copy(pos).addScaledVector(v, k);
    apex.y -= (9.81 * (delay - k)) / drag;
    fw.pool.trails.add(pos, v.x, v.y, v.z, t, delay + 0.15, c, white, 0.4, 0.74, drag, 1, ground);
    fw.pool.spawn(finale ? 54 : 27, (i) => {
      const az = Math.random() * tau;
      const u = randRange(-1, 1);
      const speed = randRange(1.1, 2.8);
      const r = Math.sqrt(1 - u * u) * speed;
      const ink = Math.random() < 0.18 ? white : c;
      fw.pool.set(
        i,
        apex.x,
        apex.y,
        apex.z,
        Math.cos(az) * r,
        speed * u,
        Math.sin(az) * r,
        ink.r * 4,
        ink.g * 4,
        ink.b * 4,
        t + delay,
        randRange(0.46, 1.05),
        randRange(0.025, 0.055),
        0.56,
        1.15,
        Math.random() < 0.4 ? 23 : 0,
        CELL.GLOW,
        0.05
      );
    });
  }
  fw.audio.play('shot', pos, {
    gain: finale ? 0.78 : 0.34,
    rate: finale ? 0.85 : 1.32,
    refDistance: 2.4,
    send: 0.28,
  });
  fw.audio.play('crackle', apex, {
    gain: finale ? 0.9 : 0.34,
    startDelay: delay,
    refDistance: 3,
    rate: 1.24,
    send: 0.3,
  });
}

export function updateBloom(fw, e, dt, time) {
  const n = e.age / e.duration;
  const root = e.item.root;
  root.localToWorld(pos.set(0, e.item.nozzleY, 0));
  root.getWorldQuaternion(orientation);
  const ground = fw.groundHeight(pos.x, pos.z);
  const envelope = clamp(Math.min(n * 10, (1 - n) * 15), 0, 1);
  const pulse = 0.5 + 0.5 * Math.sin(13 * e.age + e.phase);
  const power = envelope * (0.8 + 0.2 * pulse);
  const spinning = n > 0.2;
  const arms = n < 0.59 ? 2 : 5;
  const hot = colors[Math.floor(n * 7) % colors.length];
  if (n >= beats[e.beat]) bouquet(fw, time, e.beat++, ground);
  e.sound?.setPosition(pos);
  e.sound?.setGain(power * (0.78 + n * 0.48));
  e.sound?.setRate(0.84 + n * 0.38 + pulse * 0.07);
  if (!e.lightSlot) e.lightSlot = fw._acquireEmitterLight(e);
  if (e.lightSlot) {
    const light = e.lightSlot.light;
    light.position.copy(pos).y += 0.48;
    light.color.lerp(hot, 1 - Math.exp(-dt * 8));
    light.intensity = power * (4 + 3 * pulse);
  }

  // Alternating arcing jets wind around a much finer, hot central plume.
  // Count by elapsed time, not display refresh rate.
  e.acc += dt * power * (390 + 230 * n);
  const count = Math.floor(e.acc);
  e.acc -= count;
  fw.pool.spawn(count, (i) => {
    const j = e.serial++;
    const arm = (j >> 1) % arms;
    const core = j % 2 === 0;
    const a = e.age * (arms === 2 ? 4.5 : -3.6) + (arm * tau) / arms;
    const spread = (core ? 0 : spinning ? 3.1 + pulse * 0.8 : 1.35) * power;
    const jitter = core ? 1.5 : 0.45;
    const c = core ? (j % 6 ? white : hot) : colors[(arm * 2 + Math.floor(n * 4)) % colors.length];
    const speed = (core ? randRange(3, 10.4) : randRange(8, 12.4)) * (0.45 + 0.55 * power);
    v.set(
      Math.cos(a) * spread + randRange(-jitter, jitter),
      speed,
      Math.sin(a) * spread + randRange(-jitter, jitter)
    ).applyQuaternion(orientation);
    const life = core ? randRange(0.28, 0.86) : randRange(1.15, 1.92);
    const drag = core ? 1.45 : 0.81;
    const birth = time - Math.random() * dt;
    if (j % 14 === 3) fw.pool.trails.add(pos, v.x, v.y, v.z, birth, life, c, c, 0.28, 0.36, drag, 1, ground);
    fw.pool.set(
      i,
      pos.x,
      pos.y,
      pos.z,
      v.x,
      v.y,
      v.z,
      c.r * 4,
      c.g * 4,
      c.b * 4,
      birth,
      life,
      core ? randRange(0.012, 0.025) : randRange(0.024, 0.046),
      1,
      drag,
      j % 7 === 1 ? 23 : 0,
      CELL.GLOW,
      core ? 0.03 : 0.06
    );
  });
  e.smoke += dt * power * 7;
  if (e.smoke >= 1) {
    e.smoke--;
    fw.pool.spawn(1, (i) =>
      fw.pool.set(
        i,
        pos.x,
        pos.y + 0.12,
        pos.z,
        WIND.x * 0.6,
        1.55,
        WIND.z * 0.6,
        0.36,
        0.33,
        0.3,
        time,
        1.7,
        0.44,
        0.025,
        0.68,
        -0.85
      )
    );
  }
}
