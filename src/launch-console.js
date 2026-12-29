// The launch console at camp: one big lever, a flight stick and a clock. Both
// handles follow the same small contract as the show's plunger, so either hand
// (or a tap on a screen) works them.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { terrainHeight } from './terrain.js';
import { clamp } from './utils.js';

export const CONSOLE = new THREE.Vector3(3.15, 0, -0.95);
const local = new THREE.Vector3();
const spot = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const hits = [];
const ROW = 0.32;
const SPOTS_ORDER = ['camp', 'foot', 'bunker', 'deck'];
export const SPOT_NAMES = { camp: 'Camp', foot: 'Rocket', bunker: 'Bunker', deck: 'Tower' };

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
    this.root = new THREE.Group();
    this.tip = new THREE.Object3D();
    this.root.add(this.tip);
  }
  get armed() { return this.kind === 'lever' ? this.console.site.state === 'ready' || this.console.site.canSkip : this.console.site.canFly; }
  get label() { return this.console.label(this.kind); }
  barWorldPos(out) { return this.tip.getWorldPosition(out); }
  beginGrab() {
    if (this.grabbed) return false;
    if (this.kind === 'stick' && !this.console.site.takeStick('hand')) return false;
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
    if (this.kind === 'lever') { if (site.start()) this.console.throwLever(); }
    else site.takeStick(site.pilot ? null : 'screen');
  }
  dragTo(hand, source) {
    if (!this.grabbed) return;
    const { console: c } = this;
    c.root.updateMatrixWorld();
    c.root.worldToLocal(local.copy(hand)).sub(this.root.position);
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
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, emissive: 0x24180f });
    root.add(new THREE.Mesh(painted([
      [box(0.5, 0.04, 0.36, 0, 0.02, 0), 0x20242c],
      [box(0.3, 0.8, 0.2, 0, 0.42, -0.02), 0x39414f],
      [box(0.74, 0.09, 0.42, 0, 0.86, 0, 0.3), 0xc9702a],
      [box(0.68, 0.02, 0.36, 0, 0.907, 0.012, 0.3), 0x1c2028],
      [box(0.62, 0.45, 0.04, 0, 1.165, -0.215, -0.16), 0x20242c],
    ]), paint));

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 368;
    this.ctx = canvas.getContext('2d');
    this.map = new THREE.CanvasTexture(canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.417), new THREE.MeshBasicMaterial({ map: this.map, toneMapped: false }));
    screen.position.set(0, 1.168, -0.192);
    this.screen = screen;
    screen.rotation.x = -0.16;
    root.add(screen);

    const bar = (r, h, y, n = 8) => new THREE.CylinderGeometry(r, r, h, n).translate(0, y, 0);
    this.leverHandle = new Handle(this, 'lever');
    this.leverHandle.root.position.set(-0.2, 0.9, 0.04);
    this.leverHandle.tip.position.y = 0.22;
    this.leverHandle.root.add(new THREE.Mesh(painted([
      [bar(0.012, 0.22, 0.11), 0x9aa3b0],
      [new THREE.CylinderGeometry(0.026, 0.026, 0.14, 10).rotateZ(Math.PI / 2).translate(0, 0.22, 0), 0xe0321f],
    ]), paint));
    this.stick = new Handle(this, 'stick');
    this.stick.root.position.set(0.2, 0.9, 0.04);
    this.stick.tip.position.y = 0.15;
    this.stick.root.add(new THREE.Mesh(painted([
      [bar(0.011, 0.12, 0.05), 0x9aa3b0],
      [new THREE.CylinderGeometry(0.024, 0.02, 0.11, 10).translate(0, 0.14, 0), 0x14171d],
      [new THREE.SphereGeometry(0.014, 8, 5).translate(0, 0.2, 0.004), 0x4be0ff],
    ]), paint));
    root.add(this.leverHandle.root, this.stick.root);
    this.lever = -1;
    this.handles = [this.leverHandle, this.stick];
    root.updateMatrixWorld(true);
  }

  // Stand where the player will arrive, an arm's length in front of them.
  place(spot) {
    const { root } = this;
    if (spot.id === 'camp') root.position.copy(this.home);
    else root.position.set(0, 0, -0.8).applyAxisAngle(UP, spot.yaw).add(spot.stand);
    root.rotation.y = spot.yaw;
    root.updateMatrixWorld(true);
    this.key = null;
  }

  // Pointing at the screen's lower row picks a place to watch from. Pointing
  // at the lever works too, for anyone who'd rather not reach.
  pick(caster) {
    hits.length = 0;
    caster.intersectObject(this.screen, false, hits);
    const hit = hits[0];
    if (hit && hit.distance < 6 && hit.uv.y < ROW) {
      const i = Math.min(3, Math.floor(hit.uv.x * 4));
      this.hover = i;
      this.hoverAt = performance.now();
      return { travel: SPOTS_ORDER[i], point: hit.point, distance: hit.distance };
    }
    return null;
  }

  throwLever() { this.falling = true; }

  label(kind) {
    const { site } = this;
    if (kind === 'stick') return site.canFly ? (site.pilot ? 'Let go · Autopilot lands it' : 'Fly the booster home by hand') : 'Flight stick · Wakes when the booster comes home';
    return site.canSkip ? 'Bring up the next rocket' : site.state === 'ready' ? (site.blocked?.() ? 'The launch waits for the show to end' : 'Launch the rocket') : 'Launch in progress';
  }

  // Big line, small line and color for the clock face
  text() {
    const { site } = this, { state } = site;
    const t = Math.max(0, site.clock);
    const plus = (s) => 'T+' + Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    if (state === 'ready') return site.blocked?.() ? ['HOLD', 'Show in progress', '#ffcf7a'] : ['GO', 'Push the red lever to launch', '#8dffb0'];
    if (state === 'count' && site.tooClose && site.clock > -9) return ['T-' + Math.ceil(-site.clock), 'GET CLEAR! Pick Bunker below', '#ff6a50'];
    if (state === 'count') return ['T-' + Math.ceil(-site.clock), site.clock < -9 ? 'Fueling complete' : site.clock < -3 ? 'All systems go' : 'Main engine start', '#ffd584'];
    if (state === 'flight') return [plus(site.flight.t), Math.round((site.flight.y - 18) / 10) * 10 + ' m', '#ffffff'];
    if (state === 'coast') return [plus(33 + t), 'Booster turning for home', '#ffffff'];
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
    this.stick.root.rotation.set(this.tilt.y * 0.4, 0, -this.tilt.x * 0.4);
    if (performance.now() - (this.hoverAt ?? 0) > 120) this.hover = -1;
    const lines = this.text(), key = lines.join() + this.hover + this.site.spot?.id;
    if (key === this.key) return;
    this.key = key;
    const { ctx: g } = this;
    g.fillStyle = '#081019';
    g.fillRect(0, 0, 512, 368);
    g.textAlign = 'center';
    g.fillStyle = lines[2];
    g.font = '900 ' + (lines[0].length > 6 ? 96 : 132) + 'px sans-serif';
    g.fillText(lines[0], 256, 145, 490);
    g.fillStyle = '#c4d2e6';
    g.font = '600 36px sans-serif';
    g.fillText(lines[1], 256, 215, 490);
    SPOTS_ORDER.forEach((id, i) => {
      const here = this.site.spot?.id === id;
      g.fillStyle = here ? '#ffba4a' : this.hover === i ? '#37587c' : '#182839';
      g.beginPath();
      g.roundRect(i * 128 + 6, 262, 116, 96, 16);
      g.fill();
      g.fillStyle = here ? '#140f13' : '#ffffff';
      g.font = '700 31px sans-serif';
      g.fillText(SPOT_NAMES[id], i * 128 + 64, 321, 106);
    });
    this.map.needsUpdate = true;
  }

  distanceTo(point) { return this.root.getWorldPosition(spot).distanceTo(point); }
}
