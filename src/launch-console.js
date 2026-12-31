// The launch console at camp: one big lever, a flight stick and a clock. Both
// handles follow the same small contract as the show's plunger, so either hand
// (or a tap on a screen) works them.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';
import { clamp } from './utils.js';
import { W, H, LABELS, PAYLOADS, panelGeometry, panelKey, paintPanel } from './flight-panel.js';

export const CONSOLE = new THREE.Vector3(3.15, 0, -0.95);
const local = new THREE.Vector3();
const spot = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const hits = [];
// What the lift has just climbed past, by height in metres
const HEIGHTS = [[0, 'Going up. Hold on.'], [15, 'Level with the 33 engines'], [32, 'A ten-story building'], [57, 'The Leaning Tower of Pisa'],
  [71, 'A 747 standing on its tail'], [88, 'Top of the booster'], [96, 'Big Ben'], [108, 'Almost at the nose']];
export const SPOT_NAMES = LABELS;

function painted(parts) {
  return mergeGeometries(parts.map(([g, color]) => {
    const c = new THREE.Color(color), n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  }));
}

class Handle {
  constructor(console, kind) {
    this.console = console;
    this.kind = kind;
    this.grabbed = false;
    this.offset = new THREE.Vector3();
    this.root = new THREE.Group();
    this.tip = new THREE.Object3D();
    this.root.add(this.tip);
  }
  get armed() { if (this.kind === 'abort') return this.console.site.canAbort; return this.kind === 'lever' ? this.console.site.state === 'ready' || this.console.site.canSkip : this.console.site.canFly; }
  get cue() {
    const { site } = this.console;
    if (this.kind === 'abort') return !site.canAbort ? 'Abort' : site.guardUp ? (site.state === 'count' ? 'Stop the count' : 'Blow it up') : 'Lift the guard';
    if (this.kind === 'stick') return site.canFly ? 'Grab to land it' : 'For landing';
    return this.armed ? 'Grab and push' : 'Launching';
  }
  get label() { return this.console.label(this.kind); }
  barWorldPos(out) { return this.tip.getWorldPosition(out); }
  // hand: where it closed, in the world. The handle follows its movement from
  // there, so pointing and pulling from a step away works like reaching out.
  beginGrab(hand = null) {
    if (this.grabbed) return false;
    if (this.kind === 'stick' && !this.console.site.takeStick('hand')) return false;
    if (this.kind === 'abort' && !this.console.pushAbort()) return false;
    this.offset.set(0, 0, 0);
    if (hand) this.barWorldPos(this.offset).sub(hand);
    this.grabbed = true;
    return true;
  }
  endGrab() {
    this.grabbed = false;
    this.console.tilt.set(0, 0);
    if (this.kind === 'stick' && this.console.site.pilot === 'hand') this.console.site.takeStick(null);
  }
  autoPlunge() {
    const { site } = this.console;
    if (this.kind === 'abort') { if (!this.console.pushAbort()) this.refuse(); }
    else if (this.kind === 'lever') { if (site.start()) this.console.throwLever(); }
    else if (!site.takeStick(site.pilot ? null : 'screen')) this.refuse();
  }
  refuse() {
    this.console.note = this.kind === 'abort' ? 'Abort works until 30 s after liftoff' : this.kind === 'stick' ? 'Not yet. It wakes when the booster returns' : 'Launch in progress';
    this.console.noteUntil = performance.now() + 3500;
  }
  dragTo(hand, source) {
    if (!this.grabbed || this.kind === 'abort') return;
    const { console: c } = this;
    c.root.updateMatrixWorld();
    c.root.worldToLocal(local.copy(hand).add(this.offset)).sub(this.root.position);
    if (this.kind === 'lever') {
      const before = c.lever;
      c.lever = clamp(Math.atan2(-local.z, Math.max(0.04, local.y)) / 0.62, -1, 1);
      if (((before * 5) | 0) !== ((c.lever * 5) | 0)) source?.pulse?.(0.25, 22);
      if (before < 0.82 && c.lever >= 0.82) {
        const ok = c.site.start();
        source?.pulse?.(ok ? 1 : 0.2, ok ? 220 : 60);
      }
    } else {
      c.tilt.set(clamp(local.x / 0.13, -1, 1), clamp(local.z / 0.13, -1, 1));
      c.site.steerFrom(c.tilt.x, c.tilt.y, c.root.rotation.y);
    }
  }
}

export class Console {
  constructor(scene, site, audio, yaw) {
    this.site = site;
    this.audio = audio;
    const root = (this.root = new THREE.Group());
    root.name = 'Launch console';
    this.home = CONSOLE.clone();
    this.home.y = terrainHeight(CONSOLE.x, CONSOLE.z);
    this.tilt = new THREE.Vector2();
    root.position.copy(this.home);
    root.rotation.y = yaw;
    scene.add(root);
    const box = (w, h, d, x, y, z, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z);
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, emissive: 0x302015 });
    root.add(new THREE.Mesh(painted([
      [box(.82,.055,.44,0,.03,0),0x141a21],
      [box(.55,.88,.26,0,.47,0),0x126173],
      [box(.42,.8,.27,0,.47,0),0x132e38],
      [box(.048,.88,.29,-.23,.47,0),0xffbc61],
      [box(.048,.88,.29,.23,.47,0),0xffbc61],
      [box(1.395,.62,.17,0,.964,-.09,-.78),0xefe0c3],
      [box(1.414,.575,.12,0,.966,-.076,-.78),0x945731],
      [box(1.353,.573,.117,0,1,-.054,-.78),0xf5dfb2],
    ]), paint));

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext('2d');
    this.map = new THREE.CanvasTexture(canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 2;
    this.map.generateMipmaps = false;
    this.map.minFilter = THREE.LinearFilter;
    const screen = new THREE.Mesh(panelGeometry(), new THREE.MeshBasicMaterial({ map: this.map, toneMapped: false }));
    screen.position.set(0,1.055,0);
    this.screen = screen;
    screen.rotation.x = -.78;
    root.add(screen);

    const bar = (r, h, y, n = 8) => new THREE.CylinderGeometry(r, r, h, n).translate(0, y, 0);
    this.leverHandle = new Handle(this, 'lever');
    this.leverHandle.root.position.set(-.445, .959, .106);
    this.leverHandle.tip.position.y = 0.22;
    this.leverHandle.root.add(new THREE.Mesh(painted([
      [bar(.022,.22,.11),0xf6a344],
      [bar(.054,.048,.025),0x947746],
      ...[-1,1].map(s => [new THREE.CylinderGeometry(.031,.031,.012,14).rotateZ(Math.PI / 2).translate(s*.109,.22,0),0xffad47]),
      [new THREE.CylinderGeometry(.036,.036,.212,14).rotateZ(Math.PI / 2).translate(0, 0.22, 0), 0xe0321f],
    ]), paint));
    this.stick = new Handle(this, 'stick');
    this.stick.root.position.set(.352, .971, .11);
    this.stick.tip.position.y = 0.15;
    this.stick.root.add(new THREE.Mesh(painted([
      [bar(.063,.05,.024,12),0x14191c],
      [bar(0.018, 0.12, 0.05), 0x9aa3b0],
      [bar(.054,.017,.062,12),0xcb9455],
      [new THREE.CylinderGeometry(0.037, 0.033, 0.12, 10).translate(0, 0.14, 0), 0x142b39],
      [new THREE.SphereGeometry(.026, 10, 5).translate(0, 0.2, 0.004), 0x4be0ff],
    ]), paint));
    // the abort button, under a guard that has to be lifted first
    this.abort = new Handle(this, 'abort');
    this.abort.root.position.set(.55,.983,.103);
    this.abort.tip.position.y = 0.05;
    this.button = new THREE.Mesh(painted([[new THREE.CylinderGeometry(0.034, 0.036, 0.03, 14).translate(0, 0.02, 0), 0xf02314]]), paint);
    this.abort.root.add(this.button, new THREE.Mesh(painted([
      [new THREE.BoxGeometry(0.13, 0.012, 0.12), 0xf2b51d],
      ...[-1, 0, 1].map((i) => [new THREE.BoxGeometry(0.016, 0.013, 0.12).translate(i * 0.045, 0.0004, 0), 0x14171d]),
    ]), paint));
    this.guard = new THREE.Group();
    this.guard.position.set(0, 0.006, -0.055);
    const bars = [-0.055, -0.018, 0.018, 0.055].map((x) => [new THREE.BoxGeometry(0.008, 0.006, 0.112).translate(x, 0.052, 0.055), 0xf2b51d]);
    this.guard.add(new THREE.Mesh(painted([...bars,
      ...[0.004, 0.108].map((z) => [new THREE.BoxGeometry(0.118, 0.006, 0.008).translate(0, 0.052, z), 0xf2b51d]),
      ...[[-0.055, 0.004], [0.055, 0.004], [-0.055, 0.108], [0.055, 0.108]].map(([x, z]) => [new THREE.BoxGeometry(0.008, 0.052, 0.008).translate(x, 0.026, z), 0xf2b51d]),
    ]), paint));
    this.abort.root.add(this.guard);
    this.abort.root.rotation.x = .61;
    root.add(this.leverHandle.root, this.stick.root, this.abort.root);
    this.lever = -1;
    this.handles = [this.leverHandle, this.stick, this.abort];
    root.updateMatrixWorld(true);
  }

  // Stand where the player will arrive, an arm's length in front of them.
  place(spot) {
    const { root } = this;
    if (spot.id === 'camp') root.position.copy(this.home);
    const yaw = spot.yaw + (spot.aside ?? 0); // aside keeps the view ahead clear
    if (spot.id !== 'camp') root.position.set(0, 0, -0.8).applyAxisAngle(UP, yaw).add(spot.stand);
    root.rotation.y = yaw;
    root.updateMatrixWorld(true);
    this.key = null;
  }

  // The handle a hand is at, if any. Generous, because it beats the screen.
  near(hand, reach = 0.24) {
    let best = null;
    for (const h of this.handles) {
      const d = h.barWorldPos(spot).distanceTo(hand);
      // the small button never reaches out for a hand on its way elsewhere
      if (d < (h.kind === 'abort' ? Math.min(reach, 0.1) : reach) && !h.grabbed) { best = h; reach = d; }
    }
    return best;
  }

  // Give exact handle hits precedence. A generous cone for distance
  // pointing must never steal a payload or a view key behind the grip.
  pick(caster) {
    let aimed = null, tight = 1;
    for (const h of this.handles) {
      if (h.grabbed) return null; // busy hands can't travel by accident
      h.barWorldPos(spot);
      const distance = spot.distanceTo(caster.ray.origin);
      const off = caster.ray.distanceToPoint(spot) / (0.075 + 0.025 * distance);
      if (distance < 5 && off < tight) { tight = off; aimed = { handle: h, det: h, point: spot.clone(), distance }; }
    }
    if (aimed && tight < .32) return aimed;
    hits.length = 0;
    caster.intersectObject(this.screen, false, hits);
    const hit = hits[0];
    if (hit && hit.distance < 6) {
      const key = panelKey(hit.uv.x*W, (1-hit.uv.y)*H);
      if (key) {
        this.hover = key;
        this.hoverAt = performance.now();
        const action = PAYLOADS.includes(key) ? { payload: key } : { travel: key };
        return { ...action, point: hit.point, distance: hit.distance };
      }
    }
    return aimed;
  }

  select(name) {
    const ok = this.site.choosePayload(PAYLOADS.indexOf(name));
    this.note = ok ? name+' loaded' : 'Payload locked for flight';
    this.noteUntil = performance.now() + 1300;
    this.audio.playFlat('tick', { gain: .36, rate: ok ? 1.25 : .65 });
  }

  pushAbort() {
    if (!this.site.pressAbort()) return false;
    this.pushed = performance.now();
    this.audio.playFlat('tick', { gain: 0.3, rate: this.site.guardUp ? 0.8 : 0.5 });
    return true;
  }

  throwLever() { this.falling = true; }

  label(kind) {
    const { site } = this;
    if (kind === 'abort') return this.abort.cue;
    if (kind === 'stick') return site.canFly ? (site.pilot ? 'Let go · Autopilot lands it' : 'Fly the booster home by hand') : 'Flight stick · Wakes when the booster comes home';
    return site.canSkip ? 'Bring up the next rocket' : site.state === 'ready' ? (site.blocked?.() ? 'The launch waits for the show to end' : 'Launch the rocket') : 'Launch in progress';
  }

  // Big line, small line and color for the clock face
  text() {
    const { site } = this, { state } = site;
    const t = Math.max(0, site.clock);
    const plus = (s) => 'T+' + Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    if ((state === 'ready' || state === 'stacking') && site.riding) {
      const y = Math.floor(site.liftY / 2) * 2;
      return [y + ' m', HEIGHTS.findLast(([h]) => y >= h)[1], '#ffffff'];
    }
    if (state === 'ready') return site.blocked?.() ? ['HOLD', 'Show in progress', '#ffcf7a'] : ['T–00:12', 'Push the red lever to launch', '#ffba42'];
    if (site.guardUp) return state === 'count' ? ['HOLD?', 'Press again to stop the count', '#ff8a70'] : ['ABORT?', 'Press again to blow it up', '#ff5a40'];
    if (state === 'count' && site.tooClose && site.clock > -9) return ['T–00:' + String(Math.ceil(-site.clock)).padStart(2,'0'), 'GET CLEAR! Choose Pad', '#ff6a50'];
    if (state === 'count') return ['T-' + Math.ceil(-site.clock), site.clock < -9 ? 'Fueling complete' : site.clock < -3 ? 'All systems go' : 'Main engine start', '#ffd584'];
    if (state === 'flight') return [plus(site.flight.t), Math.round((site.flight.y - 18) / 10) * 10 + ' m', '#ffffff'];
    if (state === 'coast') return [plus(33 + t), site.payloadFired ? PAYLOADS[site.payload] + ' deployed' : 'Stage separation', '#ffffff'];
    if (state === 'return') return [Math.max(0, Math.round((site.back.y - 27) / 10) * 10) + ' m', site.pilot ? 'You have control' : 'Grab the stick to fly it', site.pilot ? '#7fe9ff' : '#ffd584'];
    if (state === 'caught') return ['CAUGHT', site.canSkip ? 'Lever: next rocket' : site.byHand ? 'By hand, ' + site.offCenter.toFixed(1) + ' m off center' : 'Booster is in the arms', '#8dffb0'];
    if (state === 'lost') return ['LOST', site.canSkip ? 'Lever: next rocket' : 'Well. That was exciting.', '#ff8a70'];
    return ['STACKING', 'Next rocket on the way', '#ffd584'];
  }

  update(dt) {
    if (this.falling) {
      this.lever = Math.min(1, this.lever + dt * 5);
      if (this.lever === 1) this.falling = false;
    } else if (!this.leverHandle.grabbed && (this.site.state === 'ready' || this.lever < 0.82))
      this.lever = Math.max(-1, this.lever - dt * 1.6);
    this.leverHandle.root.rotation.x = -0.62 * this.lever;
    this.guard.rotation.x += ((this.site.guardUp ? -1.9 : 0) - this.guard.rotation.x) * Math.min(1, dt * 12);
    this.button.position.y = performance.now() - (this.pushed ?? 0) < 160 ? -0.009 : 0;
    this.stick.root.rotation.set(this.tilt.y * 0.4, 0, -this.tilt.x * 0.4);
    if (performance.now() - (this.hoverAt ?? 0) > 120) this.hover = -1;
    if (!this.root.visible) return;
    const lines = this.text(), { site } = this;
    if (performance.now() < (this.noteUntil ?? 0)) lines[1] = this.note;
    const fly = site.canFly ? (site.pilot || (performance.now() / 350) & 1 ? 2 : 1) : 0;
    const ready = this.leverHandle.armed && !site.blocked?.();
    // Repaint moving instruments at most ten times a second.
    const step = ['flight','coast','return'].includes(site.state) ? Math.floor(site.time*10) : 0;
    const key = [site.state, ...lines, this.hover, site.spot?.id, fly, ready, site.canAbort, site.payload, step].join();
    if (key === this.key) return;
    this.key = key;
    paintPanel(this.ctx, site, lines, this.hover, ready);
    this.map.needsUpdate = true;
  }

  distanceTo(point) { return this.root.getWorldPosition(spot).distanceTo(point); }
}
