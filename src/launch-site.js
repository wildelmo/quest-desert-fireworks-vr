// Beyond the east shore stands a launch pad. A console at camp starts the countdown.
// About ninety seconds later the booster comes home and the tower catches it,
// unless you take the stick.
import * as THREE from 'three';
import { terrainHeight, PAD_X, PAD_Z } from './terrain.js';
import { clamp, randRange, smoothstep } from './utils.js';
import { WIND } from './wind.js';
import { CELL } from './particles.js';
import { siteUniforms, siteMaterial, boosterModel, shipModel, towerModel, armModel,
  enginesModel, liftModel, yardModels, lampModel,
  SHIP_BASE, STACK_H, TOWER_X, FIN_Y, BUNKER, DECK } from './launch-models.js';
import { CloudPool, flameMesh, engineGlow } from './launch-fx.js';
import { stepAscent, startReturn, stepReturn, MOUNT_Y, CATCH_Y, COUNT_FROM, IGNITION,
  SEPARATION, RETURN_AT } from './launch-flight.js';
import { Console } from './launch-console.js';
import { createCabin, releasePayload } from './stardust.js';
import { PAYLOADS } from './flight-panel.js';

export const PAD = new THREE.Vector3(PAD_X, 0, PAD_Z);
const SITE_YAW = Math.atan2(-PAD.x, -PAD.z);
const ARMS_UP = MOUNT_Y + FIN_Y;
const SOUND = 340;
const v = new THREE.Vector3(), w = new THREE.Vector3(), eye = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const orange = new THREE.Color(1, 0.4, 0.11);
const rnd = Math.random;

// Six places to watch from. The console travels with you. Pad-local, with
// `at` the point to face; camp keeps its own fixed spot beside the stand.
export const SPOTS = [
  { id: 'camp', name: 'Camp', x: 0, z: 0 },
  { id: 'foot', name: 'Base', x: -8, z: 18, at: [0, 0] },
  { id: 'bunker', name: 'Pad', x: BUNKER[0], z: BUNKER[1], at: [5, 0] },
  // Keep the entire tilted desk inside both rails, with space to walk
  // up to either handle and a clear sightline to the rocket on the left.
  { id: 'deck', name: 'Tower', x: DECK.x - DECK.w + 1.55, z: DECK.z - DECK.d + 2.1, y: DECK.y, at: [0, 0], aside: -1.14 },
  { id: 'ridge', name: 'Shore', x: -86, z: 140, at: [0, 0] },
  // Starboard console leaves the middle of the cabin open to the glass.
  { id: 'ship', name: 'Ship', x: 0, z: 10, y: 128, at: [0, 200], aside: -1.35 },
];
const ABORT_FOR = 30; // seconds after liftoff the red button still works
const SCORCH = 44; // nobody watches ignition from closer than this

export class LaunchSite {
  constructor(scene, fireworks, pool, audio) {
    Object.assign(this, { scene, fw: fireworks, pool, audio });
    this.shared = siteUniforms(pool);
    this.shared.uPad.value.copy(PAD);
    const mat = siteMaterial(this.shared), shipMat = siteMaterial(this.shared), plain = siteMaterial(this.shared);
    this.boosterU = mat.uniforms;
    this.shipU = shipMat.uniforms;
    const root = (this.root = new THREE.Group());
    root.name = 'Launch site';
    root.position.copy(PAD);
    root.rotation.y = SITE_YAW;
    scene.add(root);
    this.booster = boosterModel(mat);
    this.ship = shipModel(shipMat);
    this.booster.rotation.order = this.ship.rotation.order = 'YXZ';
    this.tower = towerModel(plain);
    this.payload = 1;
    this.cabin = createCabin();
    scene.add(this.cabin.root);
    this.arms = [1, -1].map((side) => armModel(plain, side));
    this.engines = [false, true].map((fine) => enginesModel(mat, fine));
    this.booster.add(...this.engines);
    this.lift = liftModel(plain);
    this.liftY = DECK.y;
    this.liftV = 0;
    [this.yard, this.crew] = yardModels(plain);
    this.crewHere = { value: 1 };
    this.lampTime = { value: 0 };
    root.add(this.booster, this.ship, this.tower, ...this.arms, this.lift, this.yard, this.crew, lampModel(this.lampTime, this.crewHere, pool.uniforms.uRes));
    this.lift.position.set(DECK.x, DECK.y, DECK.z);
    root.updateMatrixWorld(true);

    this.clouds = new CloudPool(this.shared);
    this.flame = flameMesh();
    this.glow = engineGlow();
    this.star = engineGlow(); // the ship flying on after staging
    scene.add(this.clouds.mesh, this.flame, this.glow, this.star);
    this.console = new Console(scene, this, audio, SITE_YAW);

    this.fire = { pos: new THREE.Vector3(), power: 0, color: orange.clone(), ambient: 0 };
    this.flights = 0;
    this.time = this.guard = 0;
    this.rumble = 0;
    this.history = [];
    this.steer = { x: 0, z: 0 };
    this.pilot = null; // null | 'hand' | 'screen'
    this.cloudAcc = this.dustAcc = this.iceAcc = 0;
    this.spot = SPOTS[0];
    for (const s of SPOTS) {
      if (!s.at) continue;
      s.stand = this.world(s.x, s.y ?? 0, s.z, new THREE.Vector3());
      if (s.id === 'ridge') s.stand.y = terrainHeight(s.stand.x, s.stand.z);
      this.world(s.at[0], 0, s.at[1]);
      s.yaw = Math.atan2(s.stand.x - v.x, s.stand.z - v.z);
    }
    SPOTS[0].yaw = SITE_YAW;
    SPOTS[0].stand = this.console.home.clone().add(w.set(0, 0, 0.8).applyAxisAngle(Y, SITE_YAW));
    this.eyeAt = new THREE.Vector3(0, 1.6, 0); // main.js keeps this at the player's head
    this.reset();
    this.warmUp();
  }

  // ---- state -------------------------------------------------------------

  reset() {
    this.stopSound();
    this.state = 'ready';
    this.clock = 0;
    this.hurry = false;
    this.flight = null;
    this.payloadFired = 0;
    this.lastRelease = -Infinity;
    this.back = null;
    this.pilot = null;
    this.throttle = 0;
    this.open = 0.4;
    this.armY = ARMS_UP;
    this.frost = 0.25;
    this.boosterU.uSoot.value = 0;
    this.booster.visible = this.ship.visible = true;
    this.star.visible = false;
    this.place(this.booster, 0, MOUNT_Y, 0);
    this.place(this.ship, 0, MOUNT_Y + SHIP_BASE, 0);
    this.fire.power = this.fire.ambient = 0;
    this.history.length = 0;
    this.heard = null;
    this.clouds.clear();
    this.poseArms();
  }

  get busy() { return this.state !== 'ready'; }
  get canSkip() { return !this.hurry && ((this.state === 'caught' && this.clock > 6) || (this.state === 'lost' && this.clock > 4)); }
  get canFly() { return this.state === 'return' && !!this.back && !this.back.result; }
  get tMinus() { return this.state === 'count' ? this.clock : null; }

  // One big thing at a time: the finale and a launch each fill the budget.
  start() {
    if (this.canSkip) {
      if (this.state === 'lost') this.beginStacking();
      else this.hurry = true;
      return true;
    }
    if (this.state !== 'ready' || this.blocked?.()) return false;
    this.state = 'count';
    this.clock = -COUNT_FROM;
    this.flights++;
    this.guard = 0;
    this.said = new Set();
    this.voice = null;
    this.hornAt = -99;
    return true;
  }

  // Move the console. The player is moved by Interactions.travel.
  // Boarding the lift starts the slow ride. Asking again, or boarding once a
  // launch is under way, goes straight up.
  moveTo(id) {
    if (id === 'deck') {
      const riding = this.spot.id === 'deck';
      this.liftY = riding || this.busy ? this.liftStop : DECK.y;
      this.liftWait = 2.5;
    } else this.liftY = DECK.y;
    this.liftV = 0;
    this.poseLift();
    this.spot = SPOTS.find((s) => s.id === id) ?? SPOTS[0];
    this.console.place(this.spot);
    this.cabin.root.visible = id === 'ship';
    if (this.onboard) this.poseCabin();
  }

  get onboard() { return this.spot.id === 'ship'; }
  get movingFloor() { return this.onboard || this.spot.id === 'deck'; }

  // Compress the climb to the local sky volume. Keep the window, control
  // surface and floor in one frame, independent of headset orientation.
  poseCabin() {
    const { root, earth, field, instruments } = this.cabin;
    const climb = Math.min(1, ((this.flight?.y ?? MOUNT_Y) - MOUNT_Y) / 750);
    const height = Math.max(0, climb) * (this.state === 'stacking' ? 1 - smoothstep(0, 13, this.clock) : 1);
    instruments(this, height);
    const { stand, yaw, y } = this.spot;
    stand.y = this.console.root.position.y = y + height * 750;
    root.position.copy(stand);
    root.rotation.y = yaw;
    earth.material.opacity = smoothstep(.018, .58, height);
    field.material.opacity = earth.material.opacity * .65;
    earth.visible = height > .018;
  }

  choosePayload(i) {
    if (this.busy || !PAYLOADS[i]) return false;
    this.payload = i;
    return true;
  }

  firePayload() {
    if (this.blocked?.() || this.time - this.lastRelease < 1.8) return false;
    this.lastRelease = this.time;
    const center = new THREE.Vector3();
    if (this.onboard) {
      center.set(0, 9, -72).applyAxisAngle(Y, this.spot.yaw).add(this.spot.stand);
    } else {
      this.world(-48, 240, -10, center);
    }
    releasePayload(this, center, this.eyeAt, this.onboard ? 1 : 2.35);
    return true;
  }

  // Up beside the nose for the launch, down level with the arms for the catch
  get liftStop() { return ['coast', 'return', 'caught', 'lost'].includes(this.state) ? DECK.arms : DECK.top; }
  get riding() { return this.spot.id === 'deck' && Math.abs(this.liftY - this.liftStop) > 0.5; }
  poseLift() {
    this.lift.position.y = this.liftY;
    const deck = SPOTS[3];
    deck.stand.y = this.liftY;
    if (this.spot === deck) this.console.root.position.y = this.liftY;
  }
  // Moves before the player does each frame, so the floor never slips under
  // them. Gentle starts and stops, and a steady climb in between.
  ride(dt) {
    if (this.onboard) return this.poseCabin();
    if (this.spot.id !== 'deck' || !dt) return;
    if (this.liftWait > 0 && this.state !== 'count') return void (this.liftWait -= dt);
    const go = this.liftStop - this.liftY;
    const late = this.state === 'count' && this.liftY < 70; // out of the blast
    const push = late ? 1.6 : 0.55;
    const want = Math.sign(go) * Math.min(late ? 9 : 3.2, Math.sqrt(2 * push * Math.abs(go)));
    this.liftV += clamp(want - this.liftV, -push * 1.5 * dt, push * 1.5 * dt);
    if (Math.abs(go) < 0.02) { this.liftY = this.liftStop; this.liftV = 0; }
    else this.liftY += this.liftV * dt;
    this.poseLift();
  }
  floorAt(x, z) {
    if (this.onboard) return this.spot.stand.y;
    return this.spot.id === 'deck' ? this.liftY : terrainHeight(x, z);
  }
  // Clip only requested stick/key travel, in the frame of the moving floor.
  // A real step or lean can cross a limit. Always allow zero displacement
  // and motion back inside, without pushing the tracking origin around.
  limitWalk(head, delta) {
    const ship = this.onboard;
    const yaw = ship ? this.spot.yaw : SITE_YAW;
    const local = (ship ? this.cabin.root : this.lift).worldToLocal(v.copy(head));
    delta.applyAxisAngle(Y, -yaw);
    // Cabin walls are at ±2.1 m, the rear hatch at +1.5 m and the window
    // frame at -1.45 m. Leave room to lean over the instruments.
    const halfWidth = ship ? 1.85 : DECK.w - .25;
    const front = ship ? -1.32 : -DECK.d + .25;
    const back = ship ? 1.25 : DECK.d - .25;
    delta.x = clamp(delta.x, Math.min(0, -halfWidth - local.x), Math.max(0, halfWidth - local.x));
    delta.z = clamp(delta.z, Math.min(0, front - local.z), Math.max(0, back - local.z));
    delta.applyAxisAngle(Y, yaw);
  }
  get tooClose() {
    return !this.onboard && (this.spot.id !== 'deck' || this.liftY < 40) && Math.hypot(this.eyeAt.x - PAD.x, this.eyeAt.z - PAD.z) < SCORCH;
  }
  // Push the stick away from you and the booster moves away from you,
  // whichever side of the pad you're on.
  steerFrom(x, z, yaw) {
    v.set(x, 0, z).applyAxisAngle(Y, yaw - SITE_YAW);
    this.steer.x = clamp(v.x, -1, 1);
    this.steer.z = clamp(v.z, -1, 1);
  }

  // The only way a launch fails: on purpose. The first press lifts the guard
  // for a few seconds, the second one ends it. During the count it just stops.
  get canAbort() { return this.state === 'count' || (this.state === 'flight' && this.flight.t < ABORT_FOR); }
  get guardUp() { return this.canAbort && this.guard > this.time; }
  pressAbort() {
    if (!this.canAbort) return false;
    if (!this.guardUp) this.guard = this.time + 4;
    else if (this.state === 'count') this.abort();
    else {
      this.guard = 0;
      if (this.onboard) this.onToasted?.();
      this.explode(this.world(0, this.flight.y + 45, this.flight.z).clone(), 1 + clamp(this.flight.y / 900, 0, 1.6));
    }
    return true;
  }

  // Leaving for the menu, or a second pull of the lever during the count.
  abort() {
    if (this.state === 'ready') return;
    this.reset();
  }

  takeStick(who) {
    if (who && !this.canFly) return false;
    this.pilot = who;
    this.steer.x = this.steer.z = 0;
    return true;
  }

  say(name, gain = 0.8) {
    if (this.said.has(name)) return;
    this.said.add(name);
    this.voice = this.audio.playFlat(name, { gain, priority: 20 }) ?? this.voice;
  }

  stopSound() {
    for (const k of ['roar', 'crackling', 'thunder', 'voice']) {
      this[k]?.stop?.(0.4);
      this[k] = null;
    }
  }

  place(mesh, x, y, z, tx = 0, tz = 0) {
    mesh.position.set(x, y, z);
    mesh.rotation.set(tx, 0, tz);
  }
  world(x, y, z, out = v) {
    return this.root.localToWorld(out.set(x, y, z));
  }
  poseArms() {
    for (const [i, arm] of this.arms.entries()) {
      const side = i ? -1 : 1;
      arm.position.set(TOWER_X - 5.5, this.armY, side * 5.28);
      arm.rotation.y = side * this.open * 0.62;
    }
  }

  // Where a flat-screen camera should look, in world space.
  focus(out) {
    const s = this.state;
    if (s === 'flight') return this.world(0, this.flight.y + (this.flight.t < 5 ? 36 : 12), this.flight.z, out);
    if (s === 'coast') return this.world(-48, 240, -10, out);
    if (s === 'return') return this.world(this.back.x * 0.6, Math.max(78, this.back.y + 30), this.back.z * 0.6, out);
    if (s === 'lost') return out.copy(this.wreck);
    if (s === 'caught' && (this.spot.id === 'ridge' || this.spot.id === 'camp')) {
      const rise = smoothstep(1, 3, this.clock) * (1 - smoothstep(7, 10, this.clock));
      return this.world(0, 74 + 38 * rise, 0, out);
    }
    return this.world(0, this.spot.id === 'bunker' ? 48 : 74, 0, out);
  }

  // ---- frame -------------------------------------------------------------

  update(dt, time) {
    this.time = time;
    this.throttle = 0;
    this.clock += dt;
    this[this.state + 'Phase'](dt);
    this.shine(dt, time);
    this.listen(dt, time);
    this.clouds.update(dt, this.eyeAt, WIND);
    this.console.update(dt, time);
    const near = Math.hypot(this.eyeAt.x - PAD.x, this.eyeAt.z - PAD.z) < 110;
    this.yard.visible = near;
    this.crewHere.value = this.state === 'ready' ? 1 : 0;
    this.crew.visible = near && this.state === 'ready';
    const fine = near || this.busy;
    this.engines[1].visible = fine;
    this.engines[0].visible = !fine;
    this.lampTime.value = time;
  }

  readyPhase(dt) {
    if (!this.root.visible) return;
    this.frost += (0.25 - this.frost) * Math.min(1, dt);
    this.open += (0.4 - this.open) * Math.min(1, dt * 0.6);
    this.poseArms();
    this.vent(dt, this.yard.visible ? 1.1 : 0.5);
  }

  // Cold gas rolling off the tanks
  vent(dt, rate) {
    this.cloudAcc += dt * rate;
    if (this.cloudAcc < 1) return;
    this.cloudAcc = 0;
    const s = rnd() < 0.5 ? -1 : 1;
    this.world(s * 4.6, MOUNT_Y + [22, 58, 76, 100][(rnd() * 4) | 0], 3);
    this.clouds.puff(v.x, v.y, v.z, WIND.x * 2 + s * 2, -1.5, WIND.z * 2, { size: 3, grow: 15, life: 6, rise: -1.1, alpha: 0.32 });
  }

  countPhase(dt) {
    const t = this.clock;
    this.frost = Math.min(1, this.frost + dt * 0.08);
    this.vent(dt, 3);
    this.open += (1 - this.open) * Math.min(1, dt * 0.5);
    this.poseArms();
    // Every second launch gets the real call from the last shuttle flight. Its
    // zero comes 11.6 s in. The other voice is cut to land on each second.
    if (this.flights % 2 === 0) {
      if (t >= -11.6) this.say('realCountdown', 1);
    } else {
      if (t >= -11.14) this.say('tMinus', 0.7);
      if (t >= -10.15) this.say('countdown', 1);
    }
    // The radio turns itself up as the engines light, or "liftoff" is lost
    if (t > -3) this.voice?.setGain?.(1 + 1.3 * smoothstep(-3, -0.5, t));
    if (this.tooClose && t > -9 && (this.hornAt ?? -99) < t - 3.2) {
      this.hornAt = t;
      this.audio.playFlat('klaxon', { gain: 0.3, priority: 15 });
    }
    // Still at its feet? White out, and wake up at camp under a little soot.
    if (t > -0.35 && this.tooClose) this.onToasted?.();
    if (t >= IGNITION) {
      this.throttle = smoothstep(IGNITION, -0.6, t);
      this.groundCloud(dt, this.throttle);
    }
    if (t < 0) return;
    this.state = 'flight';
    this.flight = { t: 0, v: 0, y: MOUNT_Y, z: 0, pitch: 0 };
    this.lastPuff = MOUNT_Y;
    this.iceAcc = 0;
  }

  // The flame trench throws the exhaust out both sides, then it billows.
  groundCloud(dt, power) {
    this.cloudAcc += dt * 21 * power;
    while (this.cloudAcc >= 1) {
      this.cloudAcc--;
      const s = rnd() < 0.5 ? -1 : 1, out = Math.pow(rnd(), 1.3) * 0.85 + 0.08;
      this.world(s * randRange(6, 20), randRange(3, 9), randRange(-6, 16));
      w.set(s * 58 * out, randRange(1, 9), randRange(-10, 26) * out).applyAxisAngle(Y, SITE_YAW);
      this.clouds.puff(v.x, v.y, v.z, w.x, w.y, w.z, {
        size: 21, grow: randRange(34, 62), life: randRange(22, 34), drag: 0.62, rise: randRange(0.4, 1.7), alpha: 0.88, floor: PAD.y - 1,
      });
    }
  }

  flightStep(dt) {
    const f = this.flight;
    stepAscent(f, dt);
    const h = -f.pitch; // lean away from camp
    this.place(this.booster, 0, f.y, f.z, h, 0);
    this.place(this.ship, 0, f.y + SHIP_BASE * Math.cos(h), f.z + SHIP_BASE * Math.sin(h), h, 0);
  }

  flightPhase(dt) {
    const f = this.flight;
    this.flightStep(dt);
    this.throttle = 1;
    if (f.y < 150) this.groundCloud(dt, 1 - f.y / 170);
    this.boosterU.uSoot.value = clamp(f.t / 40, 0, 0.35);
    this.frost = Math.max(0, this.frost - dt * 0.12);
    if (f.t < 6) this.shedIce(dt);
    // a column of exhaust hangs where it flew
    const size = 24 + f.y * 0.05, gap = size * 0.52;
    if (f.y > 78 && f.y - this.lastPuff > gap && f.y < 2300) {
      this.lastPuff = f.y;
      const L = this.flameLength() * 0.75;
      this.world(randRange(-3, 3), f.y - L, f.z + L * Math.sin(f.pitch));
      this.clouds.puff(v.x, v.y, v.z, randRange(-3, 3), -16, randRange(-3, 3), {
        size, grow: 18 + size * 0.7, life: randRange(20, 27), rise: 0.8, alpha: 0.6, start: 6,
      });
    }
    if (f.t < SEPARATION) return;
    // Hot staging: the ship lights while still attached.
    this.world(0, f.y + 70, f.z);
    this.fw.flashes.flash(v, 0xffd9a0, 9000, 0.7, 0);
    for (let i = 0; i < 5; i++) this.clouds.puff(v.x, v.y, v.z, randRange(-90, 90), randRange(-20, 20), randRange(-90, 90), { size: 60, grow: 300, life: 7, alpha: 0.24, drag: 0.8, heat: 0.4, cool: 2 });
    this.state = 'coast';
    this.clock = 0;
    this.booster.visible = this.ship.visible = false;
    this.star.visible = true;
    this.star.material.color.set(0xffdcb0);
    this.star.position.copy(v);
    this.starV = w.set(0, f.v * 0.9, -f.v * 0.62).applyAxisAngle(Y, SITE_YAW).clone();
  }

  shedIce(dt) {
    this.iceAcc += dt * 190;
    const n = Math.floor(this.iceAcc);
    this.iceAcc -= n;
    if (!n) return;
    const { pool, flight: f, time } = this;
    pool.spawn(n, (i) => {
      const a = rnd() * 6.283;
      this.world(Math.cos(a) * 4.9, f.y + randRange(6, 100), Math.sin(a) * 4.9);
      const lit = 0.3 + 0.7 * rnd();
      pool.set(i, v.x, v.y, v.z, Math.cos(a) * 2, f.v * 0.5 - 1, Math.sin(a) * 2,
        lit, lit * 0.72, lit * 0.5, time, randRange(1.4, 2.8), randRange(0.35, 0.8), 1, 0.12, 0, CELL.GLOW, 0.04, 0);
    });
  }

  coastPhase(dt) {
    const t = this.clock, f = this.flight;
    if (this.payloadFired < 2 && t >= 2 + 5 * this.payloadFired && this.firePayload()) this.payloadFired++;
    // the ship dwindles to a star
    this.star.position.addScaledVector(this.starV, dt);
    this.starV.multiplyScalar(1 + dt * 0.03);
    const d = this.star.position.distanceTo(this.eyeAt);
    this.star.scale.setScalar(d * 0.15 * clamp(1.25 - t / 17, 0.12, 1));
    this.star.material.opacity = clamp(1.4 - t / 11, 0, 1);
    // the booster flips and burns back toward the pad
    if (t > 1.6 && t < 8.5) {
      this.throttle = 0.4 * Math.min(1, (8.5 - t) * 2);
      f.y += (120 - t * 40) * dt;
      f.z += (f.z < 0 ? 60 : 0) * dt;
      this.place(this.booster, 0, f.y, f.z, 1.1, 0);
    }
    if (t > 5) this.say('returning');
    if (t < RETURN_AT - SEPARATION) return;
    this.state = 'return';
    this.clock = 0;
    this.back = startReturn();
    this.booster.visible = true;
    this.boosterU.uSoot.value = 1;
    this.frost = 0;
    this.boomed = false;
  }

  returnPhase(dt) {
    const b = this.back;
    const lit = b.thrust;
    stepReturn(b, dt, this.pilot ? this.steer : null);
    this.place(this.booster, b.x, b.y, b.z, b.tiltX, b.tiltZ);
    this.throttle = b.thrust ? (b.y > 260 ? 0.62 : 0.4) : 0;
    this.world(b.x, b.y, b.z);
    // Falling engines first, still glowing from reentry: a dull red spark
    // that gives your eye something to find before the burn.
    this.star.visible = !b.thrust;
    this.star.position.copy(v);
    this.star.scale.setScalar(v.distanceTo(this.eyeAt) * 0.03);
    this.star.material.opacity = 0.75;
    this.star.material.color.set(0xff5a2a);
    if (!this.boomed && b.y < 1080) {
      // The famous double crack outruns the engines.
      this.boomed = true;
      const at = v.clone();
      for (const [i, delay] of [0, 0.27].entries())
        this.audio.play('boomBig', at, { gain: 5.5, rate: i ? 0.92 : 0.86, refDistance: 150, send: 0.9, startDelay: delay, priority: 30 });
      this.shake = { at: this.time, amp: 1 };
    }
    if (!lit && b.thrust) {
      this.say('landing');
      this.clouds.puff(v.x, v.y, v.z, 0, 30, 0, { size: 20, grow: 60, life: 4, alpha: 0.4, heat: 1, cool: 1.5 });
    }
    // Pre-position the top of the truss under the fins while the returning
    // stage is still high. At contact it can settle with the booster.
    this.armY = ARMS_UP + (CATCH_Y + .6 - MOUNT_Y) * smoothstep(0, 8, b.t);
    this.open = clamp((b.y - CATCH_Y) / 34, 0.12, 1);
    if (b.y < CATCH_Y + 5 && Math.hypot(b.x, b.z) < 5) this.open = 0;
    this.poseArms();
    if (b.y < 150) {
      // the pad fills with a thin, fast sheet of steam
      this.cloudAcc += dt * 7;
      while (this.cloudAcc >= 1) {
        this.cloudAcc--;
        const a = rnd() * 6.283;
        this.world(b.x * 0.8 + Math.cos(a) * 8, 3, b.z * 0.8 + Math.sin(a) * 8);
        this.clouds.puff(v.x, v.y, v.z, Math.cos(a) * 34, 1, Math.sin(a) * 34, { size: 9, grow: 26, life: randRange(6, 11), drag: 0.8, rise: 1.2, alpha: 0.6, floor: 0 });
      }
    }
    if (!b.result) return;
    if (b.result === 'caught') {
      this.state = 'caught';
      this.byHand = !!this.pilot;
      this.clock = 0;
      this.hang = { x: b.x, z: b.z, tx: b.tiltX, tz: b.tiltZ, y: b.y };
      this.world(0, 90, 0);
      this.audio.play('thud', v, { gain: 5, rate: 0.42, refDistance: 90, delayBySound: true, send: 1, priority: 12 });
      this.audio.play('creak', v, { gain: 3, rate: 0.5, refDistance: 60, delayBySound: true, send: 1 });
      this.offCenter = Math.hypot(b.x, b.z);
      this.salute();
      this.say('caught');
    } else {
      this.world(b.x, Math.max(6, b.y), b.z);
      this.explode(v.clone(), 0.7);
    }
    this.pilot = null;
  }

  // The tower celebrates a catch.
  salute() {
    const colors = [[0x16ffda, 0xc2fcff], [0xff5d7a, 0xffd2b0], [0xffc659, 0xfff1c9]];
    const positions = [-62, 78, -31, 49, -78, 12];
    for (let i = 0; i < 6; i++) this.fw.schedule(2 + i * 0.55 + (i === 5 ? 0.5 : 0), () => {
      if (this.state !== 'caught') return;
      const [a, b] = colors[Math.floor(i / 2)];
      this.world(positions[i], 151 + 9 * i, randRange(-30, -6));
      this.fw.burst(v.clone(), { pattern: i === 5 ? 'chrys' : 'peony', size: i === 5 ? 1.05 : 0.7, palette: { a, b }, sound: i === 5 ? 'big' : 'med' });
    });
  }

  caughtPhase(dt) {
    if (this.hurry) this.clock += dt * (this.clock < 9 ? 6 : 1.4);
    const t = this.clock, h = this.hang;
    // engines off; it swings once in the arms and settles
    const sway = Math.exp(-t * 0.55) * Math.cos(t * 1.5);
    const settle = smoothstep(0, 2.5, t);
    this.throttle = Math.max(0, 0.36 * (1 - t * 2.5));
    const lower = smoothstep(9, 17, t), sink = Math.max(0, t - 20);
    const y = h.y + (CATCH_Y - h.y) * settle - (CATCH_Y - MOUNT_Y) * lower;
    this.place(this.booster, h.x * (1 - settle), y - sink * sink * 0.42 - sink * 1.4, h.z * (1 - settle), h.tx * sway, h.tz * sway);
    this.armY = y + FIN_Y;
    this.open = t < 18.5 ? 0 : clamp((t - 18.5) / 3, 0, 1);
    this.poseArms();
    if (t < 9) {
      this.cloudAcc += dt * 2.5;
      if (this.cloudAcc > 1) {
        this.cloudAcc = 0;
        this.world(randRange(-4, 4), y + randRange(-1, 8), 3);
        this.clouds.puff(v.x, v.y, v.z, randRange(-1, 1), 2, randRange(-1, 1), { size: 5, grow: 15, life: 6, alpha: 0.3, rise: 2 });
      }
    }
    // the used booster rides the pad lift down below ground
    if (this.booster.position.y < -76) this.beginStacking();
  }

  beginStacking() {
    this.state = 'stacking';
    this.clock = 0;
    this.hurry = false;
    this.pilot = null;
    this.booster.visible = this.ship.visible = true;
    this.boosterU.uSoot.value = 0;
  }

  // The next rocket rises out of the silo, floodlit.
  stackingPhase() {
    const u = smoothstep(0, 13, this.clock);
    const y = MOUNT_Y - (STACK_H + 24) * (1 - u);
    this.place(this.booster, 0, y, 0);
    this.place(this.ship, 0, y + SHIP_BASE, 0);
    this.armY += (ARMS_UP - this.armY) * 0.03;
    this.open = 1 - 0.6 * smoothstep(9, 13, this.clock);
    this.poseArms();
    if (this.clock >= 13.2) this.reset();
  }

  explode(at, size) {
    this.state = 'lost';
    this.clock = 0;
    this.pilot = null;
    this.wreck = at.clone();
    this.blast = size;
    this.booster.visible = this.ship.visible = this.star.visible = false;
    this.stopSound();
    this.history.length = 0;
    this.heard = null;
    const { fw, pool, clouds, time } = this;
    fw.flashes.flash(at, 0xffb45c, 14000 * size, 2.6, 0);
    fw.ambientPulse.energy = Math.max(fw.ambientPulse.energy, 1.8 * size);
    fw.ambientPulse.color.set(0xff9a4a);
    clouds.clear();
    for (let i = 0; i < 46; i++) {
      v.set(randRange(-1, 1), randRange(-0.7, 1), randRange(-1, 1)).normalize().multiplyScalar(randRange(8, 78) * size);
      clouds.puff(at.x + v.x * 0.12, at.y + v.y * 0.12, at.z + v.z * 0.12, v.x, v.y, v.z, {
        size: 40 * size, grow: randRange(60, 105) * size, life: randRange(10, 20), drag: 1.05, rise: randRange(1, 6), alpha: 0.95, heat: randRange(1.1, 1.8), cool: randRange(0.4, 0.75), floor: at.y < 60 ? 0 : -1e4,
      });
    }
    pool.spawn(900, (i) => {
      v.set(randRange(-1, 1), randRange(-0.6, 1), randRange(-1, 1)).normalize().multiplyScalar(randRange(20, 120) * size);
      pool.set(i, at.x, at.y, at.z, v.x, v.y, v.z, 1, 0.55, 0.2, time, randRange(2, 6.5), randRange(0.7, 1.9), 0.9, 0.35, 0, CELL.GLOW, 0.05, 0);
    });
    this.audio.play('boomBig', at, { gain: 9, rate: 0.62, refDistance: 170, send: 1.2, delayBySound: true, priority: 40 });
    this.audio.play('boomBig', at, { gain: 5, rate: 0.5, refDistance: 170, send: 1.4, delayBySound: true, startDelay: 0.35, priority: 30 });
    this.shake = { at: time + at.distanceTo(this.eyeAt) / SOUND, amp: 1 };
  }

  lostPhase() {
    this.fire.pos.copy(this.wreck);
    if (this.clock > 15) this.beginStacking();
  }

  flameLength() {
    if (this.state === 'flight') return clamp(46 + this.flight.t * 5.5, 46, 190);
    return this.state === 'return' ? 52 : 40;
  }

  // Draw every effect once, invisibly, so the first ignition never waits for
  // the graphics driver to compile a shader.
  warmUp() { this.cold = 4; }

  // ---- light, sound and touch ---------------------------------------------

  shine(dt, time) {
    const { shared, fire, flame, glow, booster } = this;
    const flicker = 0.94 + 0.06 * Math.sin(time * 41) * Math.sin(time * 27.3);
    let power = this.throttle * flicker;
    booster.updateMatrixWorld();
    const onFire = this.throttle > 0.01;
    if (onFire) {
      booster.localToWorld(fire.pos.set(0, -1, 0));
      const L = this.flameLength() * (0.35 + 0.65 * this.throttle);
      const u = flame.material.uniforms;
      u.uFrom.value.copy(fire.pos);
      u.uAxis.value.set(0, -1, 0).transformDirection(booster.matrixWorld);
      u.uSize.value.set(this.state === 'return' ? 15 : 27 + L * 0.13, L);
      u.uTime.value = time;
      u.uPower.value = Math.min(1, this.throttle * 1.6) * flicker;
      // the return burns 13 engines, then the center three
      const few = this.state === 'return', last = few && this.back.y < 170;
      const curtain = flame.children[0].material.uniforms;
      curtain.uBase.value.copy(booster.matrixWorld);
      curtain.uRound.value += ((last ? 1.5 : few ? 2.8 : 4.3) - curtain.uRound.value) * Math.min(1, dt * 3);
      curtain.uLong.value = few ? 24 : 38;
      this.boosterU.uBurn.value.set(1, last ? 0 : 1, few ? 0 : 1).multiplyScalar(u.uPower.value);
      const d = fire.pos.distanceTo(this.eyeAt);
      glow.position.copy(fire.pos).addScaledVector(u.uAxis.value, 4);
      glow.scale.setScalar(Math.max(74 * this.throttle, d * 0.13) * flicker);
      glow.material.opacity = Math.min(1, this.throttle * 1.5) * (0.5 + 0.5 * smoothstep(150, 700, d));
      // light the ground from the plume's middle, not from inside the pad
      fire.pos.y = Math.max(12, fire.pos.y - 9);
    } else if (this.state === 'lost') power = 1.7 * this.blast * Math.exp(-this.clock * 0.5) * flicker;
    if (!onFire) this.boosterU.uBurn.value.multiplyScalar(Math.exp(-dt * 2.2)); // the bells cool
    flame.visible = onFire && fire.pos.distanceTo(this.eyeAt) < 6000;
    glow.visible = onFire;
    if (this.cold > 0) {
      this.cold--;
      if (!onFire) {
        flame.visible = glow.visible = this.star.visible = this.cold > 0;
        flame.material.uniforms.uPower.value = glow.material.opacity = 0;
        glow.scale.setScalar(0.01);
        this.star.material.opacity = 0;
        if (this.cold > 0 && !this.clouds.live.length) this.clouds.puff(PAD.x, 40, PAD.z, 0, 0, 0, { size: 1, grow: 0, life: 0.3, alpha: 0.005 });
      }
    }
    fire.power += (power - fire.power) * Math.min(1, dt * 14);
    if (fire.power < 0.003) fire.power = 0;
    fire.ambient = fire.power / (1 + (fire.pos.distanceTo(this.eyeAt) / 620) ** 2);
    shared.uFire.value.set(fire.pos.x, fire.pos.y, fire.pos.z, fire.power * 2.1);
    shared.uFlood.value += ((this.state === 'caught' ? 1.7 : 1) - shared.uFlood.value) * Math.min(1, dt * 1.5);
    this.boosterU.uFrost.value = this.shipU.uFrost.value = this.frost * 0.75;
  }

  // Sound leaves the engines now and is heard later. Keep a short record of
  // where the engines were and replay it at 340 m/s: the ground lights up
  // first, and the roar is still rolling in long after staging.
  listen(dt, time) {
    const h = this.history;
    const last = h[h.length - 1] ?? this.heard;
    if (this.throttle > 0 || last?.k > 0) {
      if (!last || time - last.t > 0.045) h.push({ t: time, k: this.throttle, x: this.fire.pos.x, y: this.fire.pos.y, z: this.fire.pos.z });
    }
    while (h.length) {
      const e = h[0], d = Math.hypot(e.x - this.eyeAt.x, e.y - this.eyeAt.y, e.z - this.eyeAt.z);
      if (e.t + d / SOUND > time) break;
      this.heard = Object.assign(this.heard ?? {}, e, { d });
      h.shift();
    }
    const now = this.heard;
    if (now?.k > 0.01) {
      this.roar ??= this.audio.play('roar', now, { loop: true, gain: 0.001, refDistance: 75, priority: 50, send: 0.5, lowpass: 900 });
      // A real launch recorded from far off carries the low roll underneath
      this.thunder ??= this.audio.play('launchRumble', now, { loop: true, gain: 0.001, refDistance: 140, priority: 40, send: 0.3 });
      this.crackling ??= this.audio.play('rocketCrackle', now, { loop: true, gain: 0.001, refDistance: 65, priority: 45, send: 0.35, lowpass: 9000 });
      this.roar?.setPosition(now);
      this.roar?.setGain(3.8 * now.k);
      this.roar?.setLowpass(clamp(1700 - now.d * 0.9, 190, 1500));
      this.thunder?.setPosition(now);
      this.thunder?.setGain(1.6 * now.k);
      this.crackling?.setPosition(now);
      this.crackling?.setGain(3.1 * now.k * now.k);
      this.crackling?.setLowpass(clamp(11000 - now.d * 13, 420, 10000));
    } else if (this.roar || this.crackling) {
      this.roar?.stop(1.4);
      this.crackling?.stop(0.8);
      this.thunder?.stop(3);
      this.roar = this.crackling = this.thunder = null;
    }
    // Felt through both controllers, in step with what is heard.
    let feel = now ? now.k * Math.min(1, (100 / Math.max(now.d, 30)) ** 0.9) * (0.72 + 0.28 * Math.sin(time * 31) * Math.sin(time * 19)) : 0;
    if (this.shake && time >= this.shake.at) {
      const k = this.shake.amp * Math.exp(-(time - this.shake.at) * 3.2);
      feel = Math.max(feel, k);
      if (k < 0.02) this.shake = null;
    }
    this.rumble = clamp(feel, 0, 1);
    this.raiseDust(dt, time);
  }

  // Loose sand jumps around your feet while the pressure wave is on you.
  raiseDust(dt, time) {
    if (this.onboard || this.rumble < 0.3) return;
    this.dustAcc += dt * 130 * this.rumble;
    const n = Math.floor(this.dustAcc);
    this.dustAcc -= n;
    const { pool, eyeAt, rumble } = this;
    if (n) pool.spawn(n, (i) => {
      const a = rnd() * 6.283, r = 0.8 + Math.sqrt(rnd()) * 13;
      const x = eyeAt.x + Math.cos(a) * r, z = eyeAt.z + Math.sin(a) * r;
      pool.set(i, x, terrainHeight(x, z) + 0.02, z, randRange(-0.2, 0.2), randRange(0.5, 1.5) * rumble, randRange(-0.2, 0.2),
        0.5, 0.33, 0.19, time, randRange(0.25, 0.6), randRange(0.012, 0.03), 0.6, 0.4, 0, CELL.GLOW, 0.02, 0);
    });
  }
}
