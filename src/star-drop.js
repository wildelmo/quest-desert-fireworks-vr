import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { print, star, lettering } from './stand.js';
import { terrainHeight } from './terrain.js';
import { starSkip } from './echo.js';
import { ARCH, traceArch } from './echo-shore.js';
import { LAKE_Y, onLake } from './playa.js';
import { clamp, randRange } from './utils.js';

// The three orbs keep their own slots, even when both hands are playing.
const recipes = [
  { name: 'Cherry', a: 0xff1248, b: 0xff9844, pattern: 'dahlia', echo: 'heart', size: 1.09, side: -0.23 },
  { name: 'Lagoon', a: 0x00eac7, b: 0x247dff, pattern: 'corona', echo: 'saturn', size: 1.17, side: 0 },
  { name: 'Prism', a: 0xad41ff, b: 0xff367a, pattern: 'prism', echo: 'ring', size: 1.18, side: 0.19 },
];
const tau = Math.PI * 2;
const tmp = new THREE.Vector3();
const yaw = -0.73;
const center = new THREE.Vector3(0.94, terrainHeight(0.94, -1.48), -1.48);
const cupX = 0.413;
const lipY = 1.03;
const seatY = 0.842;
const sphere = new THREE.SphereGeometry(0.094, 24, 16);
function ballModel(recipe, index) {
  const main = '#' + recipe.a.toString(16).padStart(6, '0');
  const secondary = '#' + recipe.b.toString(16).padStart(6, '0');
  const map = print(768, 384, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, secondary);
    grad.addColorStop(0.32, main);
    grad.addColorStop(0.62, main);
    grad.addColorStop(1, '#110f2a');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 24; i++) {
      g.fillStyle = '#fff6c234';
      g.fillRect(i * 32, 0, 7, h);
    }
    for (const y of [78, 292]) {
      g.fillStyle = '#3c132d';
      g.fillRect(0, y - 8, w, 22);
      g.fillStyle = '#ffcb60';
      g.fillRect(0, y - 5, w, 10);
      g.fillStyle = '#ffebae';
      g.fillRect(0, y + 8, w, 3);
    }
    for (let i = 0; i < 3; i++) {
      const x = 202 + 256 * i;
      g.fillStyle = '#ffcd67';
      g.beginPath();
      g.arc(x, 184, 68, 0, tau);
      g.fill();
      g.fillStyle = '#101632';
      g.beginPath();
      g.arc(x, 184, 59, 0, tau);
      g.fill();
      g.fillStyle = '#fff1b6';
      if (index === 0) {
        g.beginPath();
        g.moveTo(x, 222);
        g.bezierCurveTo(x - 87, 158, x - 22, 122, x, 163);
        g.bezierCurveTo(x + 22, 122, x + 87, 158, x, 222);
        g.fill();
      } else if (index === 1) {
        g.beginPath();
        g.arc(x, 184, 26, 0, tau);
        g.fill();
        g.strokeStyle = '#fff1b6';
        g.lineWidth = 6;
        g.beginPath();
        g.ellipse(x, 184, 48, 12, -0.48, 0, tau);
        g.stroke();
      } else star(g, x, 184, 49, 8, 0.49);
      for (const offset of [-26, 0, 26]) star(g, (x + 128) % w, 184 + offset * 1.75, offset ? 11 : 25, 4);
    }
  });
  return new THREE.Mesh(
    sphere,
    new THREE.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xffffff,
      emissiveIntensity: 0.72,
      metalness: 0.18,
      roughness: 0.28,
    })
  );
}

// One vertex-colored mesh for the inlaid cabinet, legs, cups and fluted
// column. Only the sign, pulse ring and three orbs need separate draws.
function cabinet(scene) {
  const rack = new THREE.Group();
  rack.position.copy(center);
  rack.rotation.y = yaw;
  rack.name = 'Star Drop';
  scene.add(rack);
  const parts = [];
  const brass = 0xe79438,
    gold = 0xffce72,
    wood = 0x72391f,
    navy = 0x182044,
    ink = 0x070917,
    plum = 0x94234a;
  const color = new THREE.Color();
  function part(g, x, y, z, c) {
    const count = g.attributes.position.count;
    const attr = new Float32Array(count * 3);
    color.set(c);
    for (let i = 0; i < count; i++) color.toArray(attr, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(attr, 3));
    parts.push(g.translate(x, y, z));
  }
  const box = (x, y, z, w, h, d, c) => part(new THREE.BoxGeometry(w, h, d), x, y, z, c);
  const band = (x, y, r, h, c, top = r) => part(new THREE.CylinderGeometry(top, r, h, 32), x, y, 0, c);
  const hoop = (x, y, r, wire, c) =>
    part(new THREE.TorusGeometry(r, wire, 6, 32).rotateX(-Math.PI / 2), x, y, 0, c);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const x = 0.534 * side,
        z = 0.18 * end;
      box(x, 0.26, z, 0.078, 0.55, 0.078, wood);
      box(x, 0.044, z, 0.084, 0.09, 0.084, brass);
      box(x, 0.429, z, 0.085, 0.05, 0.085, brass);
    }
    box(0.534 * side, 0.19, 0, 0.058, 0.072, 0.35, wood);
    box(0, 0.32, 0.18 * side, 1.05, 0.06, 0.05, wood);
  }
  box(0, 0.581, 0, 1.18, 0.242, 0.468, navy);
  box(0, 0.71, 0, 1.235, 0.055, 0.52, wood);
  for (const y of [0.465, 0.692, 0.735]) box(0, y, 0, 1.245, 0.013, 0.522, brass);
  for (const s of [-1, 1]) box(s * 0.584, 0.59, 0, 0.028, 0.204, 0.474, gold);
  for (let i = 0; i < 3; i++) {
    const x = -0.46 + i * 0.244;
    band(x, 0.748, 0.11, 0.026, brass, 0.097);
    band(x, 0.77, 0.092, 0.028, ink, 0.097);
    hoop(x, 0.783, 0.09, 0.007, gold);
  }
  // Stepped, flared mouth with a dark interior below the luminous rim.
  band(cupX, 0.756, 0.176, 0.039, brass);
  band(cupX, 0.803, 0.16, 0.063, plum, 0.126);
  band(cupX, 0.836, 0.135, 0.015, gold);
  band(cupX, 0.848, 0.124, 0.012, ink);
  part(new THREE.CylinderGeometry(0.166, 0.123, 0.17, 32, 1, true), cupX, 0.929, 0, navy);
  part(new THREE.CylinderGeometry(0.149, 0.116, 0.171, 32, 1, true).scale(-1, 1, 1), cupX, 0.929, 0, ink);
  for (let i = 0; i < 16; i++) {
    const a = (tau * i) / 16;
    const flute = new THREE.BoxGeometry(0.016, 0.157, 0.014).rotateX(0.25).rotateY(a);
    part(flute, cupX + 0.147 * Math.sin(a), 0.926, 0.147 * Math.cos(a), brass);
  }
  hoop(cupX, 1.005, 0.159, 0.021, brass);
  hoop(cupX, 1.033, 0.162, 0.013, gold);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.54, metalness: 0.21 });
  // The cabinet is out of lantern reach. Bake in a warm fill rather
  // than adding another dynamic light to every material in the camp.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * (0.25 + 0.35 * max(0.0, normal.y));'
    );
  };
  rack.add(new THREE.Mesh(mergeGeometries(parts), material));
  const sign = print(1024, 192, (g, w, h) => {
    g.fillStyle = '#11132e';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#eab568';
    g.lineWidth = 5;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#ffcc6d';
    lettering(g, 'STAR  DROP', 400, 76, 106, 584);
    g.fillStyle = '#fff0cd';
    lettering(g, 'DROP IN CUP  /  SKIP ON LAKE', 400, 149, 39, 568);
    for (const x of [65, 742]) star(g, x, 95, 38, 8, 0.42);
    g.lineWidth = 13;
    g.beginPath();
    g.moveTo(826, 65);
    g.lineTo(891, 125);
    g.lineTo(956, 65);
    g.stroke();
  });
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.128, 0.207),
    new THREE.MeshBasicMaterial({ map: sign, toneMapped: false })
  );
  plaque.position.set(0, 0.58, 0.236);
  rack.add(plaque);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.158, 0.009, 8, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffd178, toneMapped: false })
  );
  ring.position.set(cupX, lipY + 0.012, 0);
  rack.add(ring);
  rack.updateMatrixWorld();
  return { rack, ring };
}

// The initial heading and strength come from the hand. Once a stone
// reaches water it bends toward the lit opening. Plan before committing,
// so a weak toss or a shot into dry ground still falls normally.
export function skipPath(start, heading) {
  const speed = Math.hypot(heading.x, heading.z);
  if (
    !Number.isFinite(speed + heading.y) ||
    speed < 2 ||
    heading.y < -speed * 0.85 ||
    heading.y > speed * 1.5
  )
    return null;
  const surface = LAKE_Y + 0.05;
  const dir = new THREE.Vector3(heading.x / speed, 0, heading.z / speed);
  const first = start.clone().setY(surface);
  const span = clamp(speed * 0.88 + heading.y * 0.24, 5, 17);
  first.addScaledVector(dir, span);
  let distance = span;
  while (!onLake(first.x, first.z)) {
    if (distance >= 21) return null;
    first.addScaledVector(dir, 0.75);
    distance += 0.75;
  }
  const gate = new THREE.Vector3(ARCH.x, surface, ARCH.z);
  const inbound = gate.clone().sub(first);
  if (inbound.length() < 15) return null;
  const reach = Math.min(10, inbound.length() * 0.24);
  inbound.normalize();
  // Approach roughly perpendicular to the arch to keep off the pillars.
  const approach = new THREE.Vector3(-Math.sin(ARCH.yaw), 0, -Math.cos(ARCH.yaw));
  if (inbound.dot(approach) < 0.48) return null;
  // Bow across the opening so a throw from the stand reads as three
  // distinct splashes even when the player is looking down its path.
  const across = new THREE.Vector3(-inbound.z, 0, inbound.x);
  const second = first
    .clone()
    .addScaledVector(inbound, reach)
    .addScaledVector(across, reach * 0.63);
  const third = first
    .clone()
    .addScaledVector(inbound, reach * 2.15)
    .addScaledVector(across, reach * 0.52);
  if (![second, third].every((p) => onLake(p.x, p.z))) return null;
  const end = gate.clone().addScaledVector(gate.clone().sub(third).normalize(), 5).setY(8.5);
  // Fan the replies across the thrower's view and keep them this side
  // of the arch. The third spark answers first.
  const view = third.clone().sub(start).setY(0).normalize();
  const right = new THREE.Vector3(-view.z, 0, view.x);
  const centers = [1, 0, -1].map((side, i) =>
    third
      .clone()
      .addScaledVector(view, Math.min(14, third.distanceTo(gate) * 0.65))
      .addScaledVector(right, side * 16)
      .setY([22, 26, 17][i])
  );
  // Don't assist a throw across a pillar. A blocked throw stays physical.
  const path = [start.clone(), first, second, third, end];
  for (let i = 1; i < path.length; i++) {
    if (traceArch(path[i - 1], path[i])) return null;
  }
  for (let i = 0; i < centers.length; i++) {
    if (traceArch(path[i + 1], centers[i])) centers[i].copy(path[i + 1]).y += 13;
  }
  return { path, centers, view };
}

export class StarDrop {
  constructor(scene, fw, audio) {
    this.fw = fw;
    this.audio = audio;
    const { rack, ring } = cabinet(scene);
    this.rack = rack;
    this.ring = ring;
    this.rim = rack.localToWorld(new THREE.Vector3(cupX, lipY, 0));
    this.balls = recipes.map((design, i) => {
      const home = rack.localToWorld(new THREE.Vector3(-0.46 + 0.244 * i, seatY, 0));
      const root = ballModel(design, i);
      root.name = design.name;
      scene.add(root);
      const ball = {
        root,
        home,
        design,
        type: { kind: 'orb', bodyR: 0.094 },
        orb: true,
        grabY: 0,
        grabTop: 0,
        from: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      };
      this.reset(ball);
      return ball;
    });
    this.shots = 0;
    this.skips = 0;
    this.skipReady = 0;
    this.flash = 0;
    this.nextShot = 0;
    this.sparks = 0;
  }

  reset(ball) {
    if (ball.holder?.held === ball) ball.holder.held = null;
    if (ball.root.parent !== this.rack.parent) this.rack.parent.add(ball.root);
    ball.holder = ball.player = null;
    ball.state = 'idle';
    ball.root.visible = true;
    ball.root.scale.setScalar(1);
    ball.root.position.copy(ball.home);
    ball.root.rotation.set(0, yaw, 0);
  }

  aimed(ray) {
    return ray.origin.distanceToSquared(this.rim) < 81 && ray.distanceSqToPoint(this.rim) < 0.215 ** 2;
  }
  over(point) {
    return (
      Math.hypot(point.x - this.rim.x, point.z - this.rim.z) < 0.235 &&
      point.y > this.rim.y - 0.16 &&
      point.y < this.rim.y + 0.85
    );
  }

  // Aim assist for Touch users who prefer a trigger press and for flat
  // screens. Keep a stationary grip release available for normal drops.
  skipAim(ray) {
    if (ray.direction.y > 0.28 || ray.direction.y < -0.48) return null;
    return tmp.copy(ray.direction).setY(0).normalize().multiplyScalar(12);
  }

  release(ball, player, aimed, velocity) {
    ball.player = player;
    if (aimed || this.over(ball.root.position)) this.load(ball);
    else {
      const route = velocity && this.skipReady <= 0 && skipPath(ball.root.position, velocity);
      if (route) {
        this.skips++;
        this.skipReady = this.show?.running ? 4.8 : 1.6;
        starSkip(this.fw, route, ball.design);
        player?.pulse?.(0.44, 56, 2);
        player?.followLaunch?.(ball, route.view);
        ball.state = 'refill';
        ball.root.visible = false;
        ball.age = 0;
        ball.player = null;
        return;
      }
      ball.state = 'air';
      ball.age = 0;
      ball.vel.copy(velocity ?? tmp.set(0, 0, 0));
    }
  }

  load(ball) {
    ball.state = 'loading';
    ball.age = 0;
    ball.from.copy(ball.root.position);
    ball.travel = clamp(ball.from.distanceTo(this.rim) * 0.21, 0.14, 0.5);
    ball.player?.pulse?.(0.32, 35, 2);
  }

  launch(ball) {
    const { design, player } = ball;
    const fw = this.fw;
    this.shots++;
    this.flash = 0.23;
    this.nextShot = 0.33;
    this.ring.material.color.setHex(design.a);
    this.audio.play('thud', this.rim, { gain: 0.95, refDistance: 3, send: 0.32, rate: 0.78 });
    player?.pulse?.(0.95, 118, 2);
    // Put the display over the lake so the person at the stand sees the
    // whole flower. Each color has its own lane for two-handed duets.
    const dir = new THREE.Vector3(design.side, 1, -0.91).normalize();
    const small = this.show?.running;
    fw.mortarShot(this.rim, {
      dir,
      pattern: design.pattern,
      palette: design,
      size: design.size * (small ? 0.76 : 1),
      flightT: 2.15,
      speed: 60,
      driftScale: 0.045,
      tail: 'glitter',
      sound: 'big',
      liftRate: 0.82,
      onBurst: small
        ? undefined
        : (pos) => {
            fw.schedule(0.55, () =>
              fw.burst(pos, {
                pattern: design.echo,
                palette: { a: design.b, b: design.a },
                size: design.echo === 'heart' ? 1.2 : 0.58,
                sound: 'small',
                noFlash: true,
              })
            );
          },
    });
    const c = tmpColor.setHex(design.a);
    fw.pool.spawn(54, (i) => {
      const a = Math.random() * tau,
        r = randRange(0.5, 2.3);
      fw.pool.set(
        i,
        this.rim.x,
        this.rim.y,
        this.rim.z,
        r * Math.cos(a),
        randRange(1.4, 5),
        r * Math.sin(a),
        c.r * 4,
        c.g * 4,
        c.b * 4,
        fw.time,
        randRange(0.24, 0.66),
        0.026,
        1,
        0.9,
        0
      );
    });
    player?.followLaunch?.(ball, dir);
    ball.state = 'refill';
    ball.age = 0;
    ball.root.visible = false;
    ball.player = null;
  }

  update(dt, time) {
    if (this.skipReady > 0) this.skipReady -= dt;
    if (this.flash > 0) this.flash -= dt;
    if (this.nextShot > 0) this.nextShot -= dt;
    let cue;
    for (const ball of this.balls) {
      const root = ball.root;
      if (ball.state === 'idle') continue;
      if (ball.state === 'held') {
        const hand = ball.holder;
        if (!cue || hand?.overCup) cue = ball;
        continue;
      }
      ball.age += dt;
      if (ball.state === 'air') {
        const previous = tmp.copy(root.position);
        root.position.addScaledVector(ball.vel, dt);
        root.position.y -= 4.905 * dt * dt;
        root.rotateX(dt * 5);
        ball.vel.y -= 9.81 * dt;
        const stone = traceArch(previous, root.position);
        if (stone) {
          root.position.copy(stone.point).addScaledVector(stone.normal, 0.1);
          ball.vel.reflect(stone.normal).multiplyScalar(0.68);
          this.audio.play('knock', root.position, { gain: 0.72 });
        }
        // Intersect the swept path with the mouth, even at low FPS.
        if (previous.y >= this.rim.y && root.position.y <= this.rim.y) {
          previous.lerp(root.position, (previous.y - this.rim.y) / (previous.y - root.position.y));
          if (this.over(previous)) {
            root.position.copy(previous);
            this.load(ball);
            continue;
          }
        }
        if (root.position.y <= terrainHeight(root.position.x, root.position.z) + 0.09 || ball.age > 1.55) {
          this.audio.play('thud', root.position, { gain: 0.44 });
          ball.state = 'refill';
          ball.age = 0;
          root.visible = false;
        }
      } else if (ball.state === 'loading') {
        cue = ball;
        const u = Math.min(1, ball.age / ball.travel);
        root.position.lerpVectors(ball.from, this.rim, u);
        root.position.y += Math.sin(u * Math.PI) * 0.35;
        if (u === 1) {
          ball.state = 'seated';
          ball.age = 0;
          this.audio.play('knock', this.rim, { gain: 0.98, rate: 0.78, refDistance: 2.5 });
          ball.player?.pulse?.(0.45, 46, 2);
        }
      } else if (ball.state === 'seated') {
        cue = ball;
        root.position.y = this.rim.y - 0.18 * Math.min(1, ball.age * 7);
        root.scale.setScalar(Math.max(0, 1 - ball.age * 6));
        if (ball.age >= 0.24 && this.nextShot <= 0) this.launch(ball);
      } else if (ball.state === 'refill' && ball.age >= 0.9) {
        this.reset(ball);
      } else if (ball.state === 'refill' && ball.age > 0.56) {
        root.visible = true;
        root.position.copy(ball.home);
        root.rotation.set(0, yaw, 0);
        root.scale.setScalar((ball.age - 0.56) / 0.34);
      }
    }
    if (this.flash > 0) this.ring.scale.setScalar(1 + (0.34 * this.flash) / 0.23);
    else {
      const targeted = cue && (cue.state !== 'held' || cue.holder?.overCup);
      this.ring.material.color.setHex(targeted ? 0x8affc6 : (cue?.design.a ?? 0xffeea3));
      this.ring.scale.setScalar(1 + (cue ? 0.075 : 0.016) * Math.sin(time * (targeted ? 14 : 5)));
      // Draw attention to the destination only while a player has a ball.
      if (cue?.state === 'held') {
        this.sparks += dt * (targeted ? 46 : 30);
        const count = Math.floor(this.sparks);
        this.sparks -= count;
        const { r, g, b } = this.ring.material.color;
        this.fw.pool.spawn(count, i => {
          const a = Math.random() * tau;
          const x = Math.cos(a), z = Math.sin(a);
          this.fw.pool.set(i, this.rim.x + x*0.15, this.rim.y + 0.033, this.rim.z + z*0.15,
            -x*0.16, randRange(0.54,1.1), -z*0.16, r*4,g*4,b*4,
            time, randRange(0.35,0.64), randRange(0.016,0.032), 0.1, 0.65, 12);
        });
      }
    }
  }
}
const tmpColor = new THREE.Color();
