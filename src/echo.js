// Echo Arch shells. Spawn the moving branches and their delayed embers
// together. No per-star CPU updates or independent render passes.
import * as T from 'three';
import { CELL } from './particles.js';
import { traceArch } from './echo-shore.js';
import { randRange as rnd } from './utils.js';

const V = T.Vector3,
  TAU = Math.PI * 2;

const color = (h) => new T.Color(h);
const brass = color(0xff9a31),
  ivory = color(0xffe5aa),
  ice = color(0x26ffdd);
const dTime = (age, drag) => -Math.expm1(-drag * age) / drag;
function at(out, p, v, t, d, g) {
  const k = dTime(t, d);
  out.copy(p).addScaledVector(v, k);
  out.y -= (9.81 * g * (t - k)) / d;
  return out;
}
function direction(i, count, phase) {
  const y = 1 - ((i + 0.5) * 2) / count,
    r = Math.sqrt(1 - y * y),
    a = phase + 2.39996323 * i + rnd(-0.045, 0.045);
  return new V(Math.cos(a) * r, y, Math.sin(a) * r);
}
function particle(pool, i, p, v, c, w, t, life, size, g, d, tw = 0, shutter = 0, cell = CELL.GLOW) {
  pool.set(i, p.x, p.y, p.z, v.x, v.y, v.z, c.r * w, c.g * w, c.b * w, t, life, size, g, d, tw, cell, shutter);
}

export function launchEcho(fw, pad, opts, stopAt = null) {
  const { flightT: flight, dir: vel, drag: d, gravity: g } = opts;
  const { orbit, compact } = opts.echo;
  const life = stopAt ?? flight - 0.06;
  const pool = fw.pool,
    t = fw.time;
  const audio = fw.audio;
  audio.play('lift', pad, {
    gain: compact ? 0.8 : 1.55,
    refDistance: 7,
    send: 0.36,
    rate: orbit ? 1.08 : 0.91,
    delayBySound: true,
  });
  const hiss =
    !compact &&
    audio.play('whoosh', pad, { gain: 0.54, refDistance: 7, send: 0.23, rate: orbit ? 1.45 : 1.18, delayBySound: true });
  if (hiss) {
    const pr = hiss.source.playbackRate;
    const t0 = hiss.when;
    pr.setValueAtTime(pr.value, t0);
    pr.exponentialRampToValueAtTime(pr.value * 0.72, t0 + flight * 0.64);
    const gain = hiss.gainNode.gain;
    gain.setValueAtTime(gain.value, t0 + flight * 0.36);
    gain.exponentialRampToValueAtTime(0.003, t0 + flight * 0.8);
  }
  fw.flashes.flash(pad, 0xff9952, compact ? 420 : 1050, 0.38);
  const hot = orbit ? color(0xff526b) : brass;
  const q = new V(),
    v = new V();
  pool.trails.add(pad, vel.x, vel.y, vel.z, t, life, hot, ivory, 0.36, 3.1, d, g, 0);
  let j = 0;
  const tail = compact ? 55 : 159;
  pool.spawn(44 + tail, (i) => {
    const n = j++;
    if (n < 40) {
      const a = rnd(0, TAU),
        s = rnd(0.2, 3.2);
      v.set(s * Math.cos(a), rnd(2, 13), s * Math.sin(a));
      particle(pool, i, pad, v, ivory, rnd(1, 4), t, rnd(0.16, 0.52), rnd(0.17, 0.32), 1, 1.25, 0, 0.035);
    } else if (n < 44) {
      particle(pool, i, pad, vel, ivory, n === 40 ? 0.83 : 6, t, Math.max(life - 0.015, 0.001), n === 40 ? 2.6 : 0.75, g, d, 0, 0.014);
    } else {
      const age = ((n - 44 + Math.random()) / tail) * Math.max(0, life - 0.13);
      at(q, pad, vel, age, d, g);
      v.set(rnd(-1.5, 1.5), rnd(-1.1, 0.4), rnd(-0.7, 0.7));
      const phase = age * 16;
      q.x += Math.sin(phase) * 0.11;
      q.z += Math.cos(phase) * 0.11;
      if (n % 7 === 0) {
        v.x += 1.7;
        pool.set(i, q.x, q.y, q.z, v.x, v.y, v.z, 0.47, 0.44, 0.44, t + age, rnd(2.3, 4.2), rnd(1.3, 2.7), -0.025, 0.6, -1);
      } else
        particle(pool, i, q, v, hot, rnd(1.5, 5.2), t + age, rnd(0.24, 0.86), rnd(0.17, 0.36), 0.38, 1.35, rnd(15, 38), 0.018);
    }
  });
  if (stopAt === null) fw.schedule(flight, () => breakEcho(fw, opts.echo));
}

export function breakEcho(fw, { goal: target, eye, orbit, compact }) {
  const { audio, pool } = fw;
  const v = new V();
  const hue = orbit ? 0xff2153 : 0xffaf49;
  const t = fw.time;
  const main =
    !compact &&
    audio.play('boomBig', target, {
      gain: 3.9,
      refDistance: 12,
      delayBySound: true,
      rate: orbit ? 1.01 : 0.935,
      send: 0.65,
      lowpass: 7440,
    });
  if (main)
    audio.play(orbit ? 'chase' : 'fall', target, {
      gain: orbit ? 0.93 : 1.06,
      send: 0.29,
      refDistance: 12,
      decorative: true,
      priority: 0.1,
      startDelay: orbit ? 0.31 : 0.22,
      delayBySound: true,
    });
  if (compact) audio.boom(target, 0.53);
  else if (!orbit) fw.flashSprites.burst(target, hue, 1.26);
  const light = fw.flashes.flash(target, hue, compact ? 1800 : 5400, compact ? 1.55 : orbit ? 2.2 : 4.15, 3);
  const energy = compact ? 0.64 : 2.12;
  if (energy >= fw.ambientPulse.energy) {
    fw.ambientPulse.color.set(hue);
    fw.ambientPulse.energy = energy;
  }
  let n = 0;
  pool.spawn(compact ? 38 : 122, (i) => {
    const j = n++,
      a = rnd(0, TAU),
      r = rnd(0.4, 1);
    v.set(r * Math.sin(a), rnd(-0.64, 0.68), r * Math.cos(a));
    if (j < (compact ? 8 : orbit ? 28 : 49)) {
      v.multiplyScalar(rnd(6, 24));
      pool.set(
        i,
        target.x,
        target.y,
        target.z,
        v.x + 1,
        v.y,
        v.z,
        0.46,
        0.38,
        0.43,
        t + rnd(0, 0.05),
        rnd(3, 6),
        orbit ? rnd(4.2, 7.8) : rnd(5.4, 10),
        -0.025,
        0.86,
        -1
      );
    } else {
      v.multiplyScalar(rnd(15, 38));
      particle(pool, i, target, v, ivory, rnd(2.2, 4.1), t, rnd(0.15, 0.43), rnd(0.19, 0.43), 0.62, 1.49, 0, 0.027);
    }
  });
  if (orbit) orbitBreak(fw, target, eye, compact);
  else crown(fw, target, light, compact);
}

function crown(fw, p, light, compact) {
  const pool = fw.pool,
    t = fw.time;
  const n = compact ? 41 : 144,
    embers = compact ? 10 : 29,
    phase = rnd(0, TAU),
    q = new V(),
    v = new V();
  const generation = light?.generation,
    gold = color(0xffbd58);
  for (let j = 0; j < n; j++) {
    const flight = direction(j, n, phase);
    const d = rnd(1.53, 1.83),
      g = rnd(1.04, 1.48),
      life = compact ? rnd(1.62, 2.35) : rnd(3.03, 4.6);
    flight.multiplyScalar(d * (compact ? rnd(18, 23) : rnd(33, 39)));
    flight.y += 2.6;
    const amber = j % 3 ? gold : ivory;
    const birth = t + rnd(0, 0.042);
    pool.trails.add(p, flight.x, flight.y, flight.z, birth, life, brass, amber, rnd(0.95, 1.7), rnd(1.44, 2.48), d, g, 0);
    let k = 0;
    pool.spawn(2 + embers, (i) => {
      const z = k++;
      if (z <= 1) {
        particle(pool, i, p, flight, ivory, z ? 0.64 : 6.2, birth, life, z ? 1.9 : 0.52, g, d, 0, z ? 0 : 0.024);
        return;
      }
      // First follow a branch, then drift independently. Keep the whiter specks
      // near the newest part of the curve and scatter the older copper sparks.
      const age = 0.04 + ((z - 2 + Math.random()) / embers) ** 1.34 * (life - 0.35);
      at(q, p, flight, age, d, g);
      const sp = Math.exp(-d * age);
      v.copy(flight).multiplyScalar(sp);
      v.y -= 9.81 * g * dTime(age, d);
      v.multiplyScalar(rnd(0.07, 0.26));
      v.x += rnd(-1.25, 1.75);
      v.y += rnd(-0.65, 0.65);
      v.z += rnd(-0.83, 0.83);
      const late = z % 4 === 0;
      particle(
        pool,
        i,
        q,
        v,
        late ? ivory : brass,
        rnd(3.1, 7.5),
        birth + age + (late ? rnd(0.09, 0.49) : 0),
        late ? rnd(0.13, 0.36) : rnd(0.59, 1.42),
        rnd(0.205, 0.4),
        0.58,
        1.46,
        rnd(12, 36),
        0.008
      );
    });
  }
  if (compact) return;
  fw.schedule(1.03, () => {
    const center = p.clone();
    center.y -= 2.65;
    fw.flashes.flash(center, 0x00ffdf, 2850, 2.05, 1);
    // The outer gold has spread out to either side by the time the center catches.
    // Another shell may have taken this light since the first break.
    if (light && light.generation === generation) light.peak *= 0.24;
    for (const side of [-1, 1]) {
      const flank = center.clone();
      flank.x += side * 23;
      fw.flashes.flash(flank, 0xff9a32, 1170, 2.56, 6);
    }
    fw.audio.boom(center, 0.3);
    for (let j = 0; j < 65; j++) {
      const v = direction(j, 65, phase).multiplyScalar(rnd(26, 31));
      const life = rnd(1.28, 2.12);
      pool.trails.add(center, v.x, v.y, v.z, fw.time, life, ice, ice, 0.72, 1.48, 1.94, 0.59, 0);
      let n = 0;
      pool.spawn(6, (i) => {
        const k = n++;
        particle(
          pool,
          i,
          center,
          v,
          ice,
          k === 1 ? 0.38 : k ? 1.85 : 5.2,
          fw.time + k * 0.028,
          life,
          k === 1 ? 2.3 : k ? 0.27 : 0.61,
          0.59,
          1.94,
          0,
          0.016
        );
      });
    }
  });
}
function orbitBreak(fw, p, eye, compact) {
  const pool = fw.pool,
    t = fw.time;
  const rose = color(0xff113f),
    pink = color(0xff4687),
    cyan = color(0x28b5ff),
    blue = color(0x3870ff);
  const phase = rnd(0, TAU);
  const v = new V(),
    q = new V();
  const branches = compact ? 32 : 96,
    scale = compact ? 0.58 : 1;
  for (let j = 0; j < branches; j++) {
    const ray = direction(j, branches, phase).multiplyScalar(scale * rnd(31.5, 34.3));
    const life = compact ? rnd(1.8, 2.23) : rnd(2.99, 3.55),
      g = 0.53,
      d = 1.31;
    pool.trails.add(p, ray.x, ray.y, ray.z, t, life, rose, pink, 0.73, 1.55, d, g, 0);
    let k = 0;
    pool.spawn(compact ? 6 : 12, (i) => {
      const n = k++;
      if (n < 3) {
        particle(
          pool,
          i,
          p,
          ray,
          n === 0 ? rose : pink,
          [6.4, 0.63, 5.4][n],
          t,
          life,
          [0.82, 3.2, 1.64][n],
          g,
          d,
          n === 2 ? 14 : 0,
          n === 0 ? 0.021 : 0,
          n === 2 ? CELL.STAR4 : CELL.GLOW
        );
      } else {
        const age = (n - 3 + Math.random()) * 0.22;
        at(q, p, ray, age, d, g);
        v.set(rnd(-0.52, 0.52), rnd(-1.8, 0.6), rnd(-0.66, 0.66));
        particle(pool, i, q, v, rose, 4, t + age, rnd(0.18, 0.48), rnd(0.18, 0.32), 0.46, 1, 13);
      }
    });
  }
  // The two runners ignite opposite halves of a tipped ring. Construct its
  // plane at firing time. Moving the head afterwards can't rotate the ring.
  const normal = eye.clone().sub(p).normalize();
  const axis = Math.abs(normal.y) > 0.999 ? new V(0, 0, 1) : new V(0, 1, 0);
  const right = axis.cross(normal).normalize();
  const up = normal.clone().cross(right);
  const long = right.clone().multiplyScalar(0.935).addScaledVector(up, 0.355);
  const short = up.clone().multiplyScalar(0.265).addScaledVector(right, -0.101).addScaledVector(normal, 0.959);
  const count = compact ? 68 : 214;
  const ray = new V(),
    start = new V(),
    v0 = new V();
  for (let side = 0; side < 2; side++) {
    for (let j = 0; j < count; j++) {
      const u = j / count;
      const a = Math.PI * (side + u) + 0.15;
      ray.copy(long).multiplyScalar(Math.cos(a)).addScaledVector(short, Math.sin(a));
      const born = 0.28 + 0.78 * u,
        d = 1.52,
        g = 0.58;
      const speed = scale * rnd(65.8, 68.2);
      const k = dTime(born, d);
      start.copy(p).addScaledVector(ray, speed * k);
      start.y -= (g * 9.81 * (born - k)) / d;
      v0.copy(ray).multiplyScalar(speed * Math.exp(-d * born));
      v0.y -= g * 9.81 * k;
      let idx = 0;
      pool.spawn(compact ? 3 : 5, (i) => {
        const n = idx++,
          life = (compact ? rnd(1.84, 2.4) : rnd(2.89, 3.85)) - born;
        if (n === 0) {
          particle(pool, i, start, v0, cyan, 5.2, t + born, life, 0.54, g, d, rnd(7.5, 16.5), 0.011);
        } else if (n === 1) {
          particle(pool, i, start, v0, blue, 0.41, t + born, life, 1.73, g, d);
        } else if (n === 2) {
          particle(pool, i, start, v0, ivory, 1.8, t + born, 0.077, 0.96, g, d, 0, 0.02);
        } else {
          const b = rnd(0.12, 1.6);
          at(q, start, v0, b, d, g);
          v.copy(ray).multiplyScalar(rnd(1.2, 8.5));
          v.y -= g * 9.81 * dTime(b + born, d);
          v.x += rnd(-1, 1);
          v.z += rnd(-1, 1);
          particle(
            pool,
            i,
            q,
            v,
            n === 4 ? blue : cyan,
            4.25,
            t + born + b,
            rnd(0.44, 0.92),
            rnd(0.28, 0.49),
            0.5,
            0.88,
            19,
            0.052
          );
        }
      });
    }
  }
  if (compact) return;
  // The last two contacts light a quick central pistil, with a smaller reply.
  fw.schedule(0.4, () => {
    for (const sign of [-1, 1]) {
      const pos = p.clone().addScaledVector(long, sign * 25);
      fw.flashes.flash(pos, 0x2099ff, 1730, 2.7, 2);
    }
  });
  fw.schedule(1.05, () => {
    const center = p.clone();
    center.y -= 2;
    fw.audio.boom(center, 0.3);
    fw.flashes.flash(center, 0xffbd51, 960, 1.11, 1);
    for (let j = 0; j < 57; j++) {
      const ray = direction(j, 57, phase).multiplyScalar(rnd(17.8, 20.5));
      let n = 0;
      pool.spawn(9, (i) => {
        const k = n++;
        particle(
          pool,
          i,
          center,
          ray,
          k === 0 ? ivory : brass,
          k === 0 ? 6.1 : 2.45,
          fw.time + k * 0.027,
          1.04 - k * 0.033,
          k === 0 ? 0.41 : 0.26,
          0.63,
          1.67,
          0,
          0.028
        );
      });
    }
  });
}

const SKIP_DRAG = 0.105;

// Sweep the same curved flight we submit to the GPU. A straight chord can
// miss the underside of the arch, especially on the final rising arc.
export function skipArc(start, end, duration, gravity) {
  const k = dTime(duration, SKIP_DRAG);
  const vel = end.clone().sub(start);
  vel.y += (9.81 * gravity * (duration - k)) / SKIP_DRAG;
  vel.divideScalar(k);
  const prev = start.clone(), next = new V();
  const steps = Math.ceil(duration * 20);
  for (let i = 1; i <= steps; i++) {
    at(next, start, vel, duration * i / steps, SKIP_DRAG, gravity);
    if (traceArch(prev, next)) return null;
    prev.copy(next);
  }
  return { start, end, vel, duration, gravity };
}

// All contacts come from one throw. Build a single GPU arc at each bounce,
// then replay the three launch points in reverse with the same intervals.
export function starSkip(fw, { arcs, replies }, design) {
  const { audio, pool } = fw;
  const hits = replies.map((arc) => arc.start);
  const times = [0];
  for (const arc of arcs) times.push(times.at(-1) + arc.duration);
  const q = new V(),
    v = new V();
  function arc({ start, vel, duration, gravity }, scale) {
    const t = fw.time, d = SKIP_DRAG;
    pool.trails.add(start, vel.x, vel.y, vel.z, t, duration, brass, ice, 0.37, 1.44, d, gravity, 0.05);
    let j = 0;
    pool.spawn(147, (i) => {
      const n = j++;
      if (n < 3) {
        particle(
          pool,
          i,
          start,
          vel,
          n ? ice : ivory,
          n === 2 ? 0.68 : 4.4,
          t,
          duration + 0.026,
          [0.135, 0.215, 0.75][n] * scale,
          gravity,
          d,
          0,
          0.008
        );
      } else {
        const age = ((n - 3 + Math.random()) / 144) * duration;
        at(q, start, vel, age, d, gravity);
        v.set(rnd(-0.165, 0.165), rnd(0.14, 0.48), rnd(-0.19, 0.19)).multiplyScalar(scale * 0.72);
        particle(
          pool,
          i,
          q,
          v,
          n % 4 ? ivory : ice,
          rnd(1.63, 3.1),
          t + age,
          rnd(1.15, 2.28),
          rnd(0.048, 0.089) * scale,
          0.084,
          1.4,
          16
        );
      }
    });
  }
  function hit(index) {
    const p = hits[index],
      t = fw.time,
      h = 1 + index * 0.52;
    fw.flashes.flash(p, 0x0de8cc, 305 * h, 2.18);
    // Keep each landing point alive while the next arc is being traced.
    let m = 0;
    pool.spawn(374, (i) => {
      const j = m++,
        age = rnd(0.01, 1.32);
      if (j % 7 === 0) {
        particle(pool, i, p, v.set(0, 0.52, 0), ice, 0.61, t + age, 0.22, 0.61 * h, 0, 1.5);
      } else {
        const a = rnd(0, TAU),
          s = rnd(0.15, 2.11) * h;
        v.set(Math.cos(a) * s, rnd(1, 4.4) * Math.sqrt(h) * (1 - age * 0.21), Math.sin(a) * s);
        particle(
          pool,
          i,
          p,
          v,
          j % 3 ? ivory : ice,
          2.85,
          t + age,
          rnd(0.3, 0.67),
          rnd(0.024, 0.056) * h,
          1.12,
          0.82,
          13,
          0.038
        );
      }
    });
    audio.play('shot', p, {
      refDistance: 4 + index * 4,
      gain: 0.53,
      send: 0.14,
      delayBySound: true,
      rate: 1.12 + index * 0.17,
    });
    audio.play('crackle', p, {
      refDistance: 3 + index * 2,
      gain: 0.21,
      rate: 1.8 + 0.18 * index,
      send: 0.09,
      delayBySound: true,
      decorative: true,
    });
    let n = 0;
    pool.spawn(240, (i) => {
      const j = n++,
        a = (TAU * j) / 75;
      if (j < 150) {
        const speed = (j < 75 ? 2.31 : 1.64) * h;
        v.set(Math.cos(a) * speed, 0, Math.sin(a) * speed);
        particle(pool, i, p, v, ice, 0.54, t + (j < 75 ? 0 : 0.068), 1.64, 0.056 * h, 0, 1.09, 8);
      } else {
        const speed = rnd(0.6, 3.2) * h;
        v.set(Math.cos(a) * speed, rnd(1.3, 5.7) * Math.sqrt(h), Math.sin(a) * speed);
        const life = rnd(0.5, 0.91) * Math.sqrt(h);
        if (j < 164) pool.trails.add(p, v.x, v.y, v.z, t, life, ice, ivory, 0.26, 1.48, 0.76, 1.3, 0);
        particle(pool, i, p, v, j % 3 ? ice : ivory, 3.15, t, life, rnd(0.025, 0.092) * h, 1.3, 0.76, 10, 0.017);
      }
    });
  }
  function reply(index) {
    const p = hits[index];
    // Return in the same rhythm. Send the last echo past the point of impact
    // so that the final shell stays in view from the beach.
    const { end: center, duration } = replies[index];
    arc(replies[index], 1.72);
    audio.play('lift', p, { gain: 0.32, rate: 1.32, refDistance: 4, send: 0.19, delayBySound: true });
    fw.schedule(duration, () => {
      const hue = [0xffba3f, design.a, design.b][index],
        base = color(hue);
      fw.flashes.flash(center, hue, 2100, 2.07, 1.6);
      fw.audio.boom(center, index ? 0.3 : 0.61);
      const count = [75, 54, 49][index],
        phase = rnd(0, TAU);
      for (let j = 0; j < count; j++) {
        const vel = direction(j, count, phase).multiplyScalar(rnd(18.5, 22.8) * (index === 0 ? 1.22 : 0.87));
        const d = 1.8,
          life = rnd(1.75, 2.54),
          birth = fw.time;
        pool.trails.add(center, vel.x, vel.y, vel.z, birth, life, base, base, 0.64, 1.44, d, 0.8, 0.07);
        let z = 0;
        pool.spawn(12, (i) => {
          const k = z++;
          if (k < 2) {
            particle(pool, i, center, vel, k ? base : ivory, k ? 0.55 : 4.8, birth, life, k ? 1.46 : 0.34, 0.8, d, 0, 0.016);
          } else {
            const age = (k - 2 + Math.random()) * 0.14;
            at(q, center, vel, age, d, 0.8);
            v.set(rnd(-0.87, 0.87), rnd(-2, 0.7), rnd(-0.7, 0.7));
            particle(pool, i, q, v, k % 4 ? base : ivory, 3, birth + age, rnd(0.22, 0.74), rnd(0.105, 0.23), 0.7, 1.4, 23);
          }
        });
      }
    });
  }
  audio.play('swing', arcs[0].start, { gain: 0.44, rate: 1.17, refDistance: 6 });
  arc(arcs[0], 0.68);
  for (let i = 1; i <= 3; i++)
    fw.schedule(times[i], () => {
      hit(i - 1);
      arc(arcs[i], 1.03 + (i - 1) * 0.65);
    });
  fw.schedule(times[4], () => {
    const p = arcs[3].end;
    fw.flashes.flash(p, 0x17ffce, 2630, 0.64);
    audio.play('cracker', p, { gain: 1.25, rate: 0.89, send: 0.55, refDistance: 12, delayBySound: true });
    pool.spawn(109, (i) => {
      v.set(rnd(-8, 8), rnd(-5, 10), rnd(-4, 4));
      particle(pool, i, p, v, ice, 4, fw.time, 0.57, rnd(0.17, 0.42), 0.5, 0.8, 14, 0.043);
    });
  });
  [2, 1, 0].forEach((j) => fw.schedule(times[4] + 0.16 + (times[3] - times[j + 1]), () => reply(j)));
}
