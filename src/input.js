// Interaction: grabbing, planting, lighting, throwing.
//
// VR:      grip to grab (fireworks or the torch), release near the sand to
//          plant at whatever angle you're holding, or let go mid-swing to
//          throw (release hands the item its hand velocity). Touch the torch
//          flame to a fuse to light it. Left stick walks (comfort vignette),
//          right stick aims a teleport or snap-turns. Haptics run through a
//          per-hand mixer: grabs/ignites preempt ambient booms and rumbles.
// Desktop: WASD + drag to look, E grab/drop, scroll tilts, click plants
//          or lights, F quick-launches a rocket. Shares the same plant/ignite
//          logic so the whole game is testable without a headset.

import * as THREE from 'three';
import { actionFor, canLight, createPads, lightRow, readyCount, pickupPose, place, placeable, pointed, sand } from './sandbox.js';
import { alignPalm, buildGlove, flexGlove, flyerGrip } from './grips.js';
import { SPOT_NAMES } from './launch-console.js';
import { Teleport, landRig } from './teleport.js';
import { SkyPen } from './skywriting.js';
import { EFFECTS } from './conductor.js';
import { clearArch } from './echo-shore.js';
import { terrainHeight, terrainNormal } from './terrain.js';
import { clamp, randRange, randPick } from './utils.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _fA = new THREE.Vector3();
const _fB = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _qA = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const _grabList = []; // grabbables() scratch — consumed synchronously

const GRAB_RADIUS = 0.22;
const HOVER_RADIUS = GRAB_RADIUS * 1.4; // "you could grab this" halo range
const RING_N = 10;               // enough for 65 ms of motion at 120 Hz
const THROW_WINDOW = 0.065;
const RELEASE_DEBOUNCE = 0.12;   // s the grip must stay open to count
const PLANT_MAX_HEIGHT = 0.35;   // base must be this close to the ground
const FLAME_LIGHT_RADIUS = 0.16; // capsule-to-fuse distance that catches
const FLAME_GLOW_RADIUS = 0.32;  // fuse tip warms up on approach (2x light)

// ---------------------------------------------------------------------------
// comfort overlay: one head-locked quad drives the locomotion vignette and
// snap-turn blink. ?comfort=0 disables the visuals.
const COMFORT_VISUALS = typeof location === 'undefined'
  || new URLSearchParams(location.search).get('comfort') !== '0';

export const comfort = {
  _mesh: null,
  _mat: null,
  _loco: 0,
  _locoTarget: 0,
  _flash: 0,
  _hold: 0,
  _fadeDur: 0.1,

  bind(camera) {
    if (!COMFORT_VISUALS || this._mesh) return;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uVig: { value: 0 }, uFlash: { value: 0 }, uWhite: { value: 0 }, uSoot: { value: 0 } },
      // ndc-based radius: the vignette hugs the screen edge per eye no
      // matter the fov, and the quad itself can be lazily oversized
      vertexShader: `
        varying vec2 vNdc;
        void main() {
          vec4 cp = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          vNdc = cp.xy / cp.w;
          gl_Position = cp;
        }`,
      fragmentShader: `
        uniform float uVig;
        uniform float uFlash, uWhite, uSoot;
        varying vec2 vNdc;
        void main() {
          float d = length(vNdc);
          float a = clamp(uFlash + uVig * smoothstep(0.55, 1.15, d), 0.0, 1.0);
          // ragged smudges around the edge after standing too close
          float smudge = sin(vNdc.x * 9.0 + 2.0 * sin(vNdc.y * 7.0)) * sin(vNdc.y * 11.0 + 1.3);
          a = max(a, uSoot * smoothstep(0.35, 1.25, d + 0.16 * smudge) * 0.92);
          gl_FragColor = vec4(vec3(1.0, 0.96, 0.88) * uWhite, a);
        }`,
      transparent: true, depthTest: false, depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    // camera child: in webxr the camera object tracks the head, so this quad
    // is glued to the view in both modes
    mesh.position.z = -0.35;
    mesh.scale.set(4, 4, 1);
    mesh.renderOrder = 9999;
    mesh.frustumCulled = false;
    mesh.visible = false;
    camera.add(mesh);
    this._mesh = mesh;
    this._mat = mat;
  },

  /** smooth-stick speed 0..1, re-asserted every moving frame; decays when absent */
  setLocomotion(mag) {
    this._locoTarget = Math.max(this._locoTarget, clamp(mag, 0, 1) * 0.55);
  },

  /** too close to the engines: white, then a sooty few seconds */
  whiteOut() {
    this._flash = this._white = this._soot = 1;
    this._hold = 1.3;
    this._fadeDur = 1.1;
  },

  /** snap turn: a 60-80 ms dip to dark */
  snapFlash() {
    if (!COMFORT_VISUALS || this._white) return;
    this._flash = Math.max(this._flash, 0.85);
    this._hold = Math.max(this._hold, 0.07);
    this._fadeDur = 0.07;
  },

  clear() {
    this._loco = 0; this._locoTarget = 0; this._flash = 0; this._hold = 0;
    this._white = this._soot = 0;
    if (this._mesh) this._mesh.visible = false;
  },

  update(dt) {
    // vignette eases toward the stick speed (~0.15 s either way)
    this._loco += (this._locoTarget - this._loco) * Math.min(1, dt * 10);
    if (this._loco < 0.003) this._loco = 0;
    this._locoTarget = 0;
    if (this._hold > 0) this._hold -= dt;
    else if (this._flash > 0) this._flash = Math.max(0, this._flash - dt / this._fadeDur);
    if (this._flash === 0) this._white = 0;
    if (!this._white) this._soot = Math.max(0, (this._soot ?? 0) - dt / 9);
    if (!this._mat) return;
    this._mat.uniforms.uWhite.value = this._white ?? 0;
    this._mat.uniforms.uSoot.value = this._soot;
    this._mat.uniforms.uVig.value = this._loco;
    this._mat.uniforms.uFlash.value = this._flash;
    this._mesh.visible = this._loco > 0.002 || this._flash > 0.002 || this._soot > 0.002;
  },
};

function makeGhostRing() {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.012, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x7fff9a, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  group.visible = false;
  group.userData.mat = ring.material; // tinted red/green by plant validity
  return group;
}

// soft radial sprite for the per-hand grab halo (item materials are cached
// and shared across siblings — never touch their emissive for this)
let _haloTex = null;
function haloTexture() {
  if (_haloTex) return _haloTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  _haloTex = new THREE.CanvasTexture(c);
  return _haloTex;
}

// world-space point the hand should be near to grab this item
function grabCenter(item, out) {
  out.set(0, item.grabY ?? 0.1, 0);
  return item.root.localToWorld(out);
}

// Distance from a hand to the item's whole central axis (base to tip), so a
// torch or rocket can be grabbed anywhere along its stick — much more
// forgiving than a single grab point.
const _segA = new THREE.Vector3();
const _segB = new THREE.Vector3();
const _segAB = new THREE.Vector3();
const _segP = new THREE.Vector3();
function grabDistance(item, point, outClosest = null) {
  // belts: the strand is a world-space rope — you can grab it anywhere
  if (item.beltPts) {
    let best = Infinity, bp = null;
    for (const pt of item.beltPts) {
      const d = pt.p.distanceTo(point);
      if (d < best) { best = d; bp = pt.p; }
    }
    if (outClosest && bp) outClosest.copy(bp);
    return best;
  }
  if (item.flyer) {
    item.root.worldToLocal(_segA.copy(point));
    let best = Infinity;
    for (const span of item.spans) {
      span.closestPointToPoint(_segA, true, _segB);
      const d = _segB.distanceToSquared(_segA);
      if (d < best) {
        best = d;
        if (outClosest) outClosest.copy(_segB);
      }
    }
    if (outClosest) item.root.localToWorld(outClosest);
    return Math.sqrt(best);
  }
  _segA.set(0, 0, 0);
  item.root.localToWorld(_segA);
  _segB.set(0, item.grabTop ?? ((item.grabY ?? 0.1) * 2), 0);
  item.root.localToWorld(_segB);
  _segAB.subVectors(_segB, _segA);
  const lenSq = _segAB.lengthSq();
  const t = lenSq > 1e-8
    ? clamp(_segP.subVectors(point, _segA).dot(_segAB) / lenSq, 0, 1)
    : 0;
  _segP.copy(_segA).addScaledVector(_segAB, t);
  if (outClosest) outClosest.copy(_segP);
  return _segP.distanceTo(point);
}

// point-to-segment distance (the torch flame is a short capsule, not a point)
function segPointDist(a, b, p) {
  _segAB.subVectors(b, a);
  const lenSq = _segAB.lengthSq();
  const t = lenSq > 1e-8
    ? clamp(_segP.subVectors(p, a).dot(_segAB) / lenSq, 0, 1)
    : 0;
  return _segP.copy(a).addScaledVector(_segAB, t).distanceTo(p);
}

export class Interactions {
  constructor({ scene, camera, player, renderer, fireworks, world, audio }) {
    this.scene = scene;
    this.camera = camera;
    this.player = player;
    this.renderer = renderer;
    this.fireworks = fireworks;
    this.world = world;
    this.audio = audio;

    this.ghost = makeGhostRing();
    this.ghostMat = this.ghost.userData.mat;
    scene.add(this.ghost);

    this.hands = []; // XR hands
    this.floorOffset = 0;
    this.teleport = new Teleport(this);
    this.desktop = null;
    this.onExit = null; // set by main.js: leave to the menu
    this._glowMax = 0;  // strongest fuseGlow this frame (torch-hand rumble)

    // the torch's staked home: releasing it near here racks it back upright
    this.torchHome = world.torch.root.position.clone();
    this.torchHomeQuat = world.torch.root.quaternion.clone();

    // The comfort overlay rides the camera.
    comfort.bind(camera);
    this.pads = createPads(scene);

    world.launch.onToasted = () => {
      comfort.whiteOut();
      this.travel('camp');
      for (const h of this.hands) h.pulse(1, 700, 2);
    };

    // haptic hook for explosions
    fireworks.onBoom = (pos, size) => this.onBoom(pos, size);

    // leaving vr: dump queued haptics and any comfort fade mid-flight
    renderer.xr?.addEventListener?.('sessionend', () => {
      for (const h of this.hands) {
        h.pen.cancel();
        h.resetFeel?.();
      }
      this.teleport.cancel();
      comfort.clear();
    });
  }

  grabbables() {
    // held items stay in the list so the other hand can take them over.
    // reused module array: this runs per hand per frame for the hover halo
    const list = _grabList;
    list.length = 0;
    for (const item of this.fireworks.items) {
      if (item.state === 'idle' || item.state === 'planted' || item.state === 'lying'
        || item.state === 'held') list.push(item);
      // an erupting fountain, firing candle, spinning pinwheel or ripping
      // belt can be picked back up (bravely) and waved around
      else if (item.state === 'active'
        && (item.type.kind === 'fountain' || item.type.kind === 'candle'
          || item.type.kind === 'pinwheel' || item.type.kind === 'belt')) list.push(item);
    }
    for (const ball of this.world.starDrop.balls) {
      if (ball.state === 'idle' || ball.state === 'held') list.push(ball);
    }
    for(const item of this.world.flyers) if(item.state==='idle' || item.state==='held') list.push(item);
    list.push(this.world.torch);
    return list;
  }

  // Resolve the catch in world space, including any room-scale movement
  // since launch. The throwing hand has first refusal, then the other hand.
  catchTarget(owner, out, rotation) {
    if (this.desktop?.enabled && !this.desktop.held) {
      this.desktop.handAnchor.getWorldPosition(out);
      this.desktop.handAnchor.getWorldQuaternion(rotation);
      return this.desktop;
    }
    const eye = this.camera.getWorldPosition(_v4);
    if (this.renderer.xr.isPresenting && !this.teleportBusy) {
      for (let i=-1;i<this.hands.length;i++) {
        const hand = i<0 ? owner : this.hands[i];
        if (!hand?.gamepad || hand.held || hand.plunger || hand.painting || hand.pen.active) continue;
        hand.grip.getWorldPosition(out);
        if(out.y<eye.y-.48 || Math.hypot(out.x-eye.x,out.z-eye.z)<.18) continue;
        flyerGrip(true,hand.handedness,out,rotation);
        hand.palm.localToWorld(out);
        rotation.premultiply(hand.palm.getWorldQuaternion(_q1));
        return hand;
      }
    }
    this.camera.getWorldDirection(out);
    out.y=0;
    out.normalize().multiplyScalar(1.2).add(eye);
    out.y-=.26;
    return null;
  }

  catchFlyer(item,hand) {
    if (!this.grab(item,hand.palm??hand.handAnchor,hand)) return;
    hand.held=item;
    if (hand===this.desktop) {
      item.root.position.set(0,0,0);
      item.root.quaternion.identity();
      hand.follow=null;
    } else {
      hand._releaseTimer=-1;
      hand.triggerHeld=false;
      hand.pulse(.68,72,2);
    }
  }

  // ---- shared actions ----

  grab(item, holderObject, holderTag, grabPoint = null) {
    if (item.holder) return false;
    item.holder = holderTag;
    if (item.flyer) {
      item.grab(holderObject,holderTag.handedness);
      this.audio.play('knock',grabCenter(item,_v1),{gain:.45,rate:1.7});
      return true;
    }
    if (item.orb) {
      item.state = 'held';
      holderObject.add(item.root);
      item.root.position.set(holderTag.handedness === 'left' ? .075 : -.075, .017, -.075);
      item.root.quaternion.identity();
      this.audio.play('knock', grabCenter(item, _v1), { gain: 0.45, rate: 1.52 });
      return true;
    }
    // 'active' (erupting fountain, firing candle) and 'spent' keep their
    // state — overwriting would let the item read as unlit and re-ignite
    if (item.state !== 'active' && item.state !== 'spent') item.state = 'held';
    item.fallVel = 0;
    // a re-grabbed item must not remember its last throw
    item.vel = null;
    item.angVel = null;
    if (item.slotHome) {
      item.slotHome.notifyTaken(item);
      item.slotHome = null;
      item.root.scale.setScalar(1);
    }
    holderObject.attach(item.root);
    item.onGrabbed?.(holderObject, grabPoint); // belts pin the rope point nearest the grab
    this.audio.play('rustle', grabCenter(item, _v1), { gain: 0.7, refDistance: 0.8 });
    return true;
  }

  /** Release a held item; plants it if its base is near the ground. */
  release(item, aimed = false, velocity = null) {
    const owner = item.holder;
    item.holder = null;
    this.scene.attach(item.root);
    // A tracked hand can reach into a wall even when the viewer cannot.
    clearArch(item.root.position.x, item.root.position.z, item.root);
    if (item.flyer) {
      item.release(owner,velocity);
      return item.state;
    }
    if (item.orb) {
      this.world.starDrop.release(item, owner, aimed, velocity);
      return item.state;
    }

    if (item.isTorch) {
      // let go over the stake spot and it racks itself back upright
      const home = this.torchHome;
      const p = item.root.position;
      if (home && Math.hypot(p.x - home.x, p.z - home.z) < 0.35
        && Math.abs(p.y - home.y) < 1.2) {
        p.copy(home);
        item.root.quaternion.copy(this.torchHomeQuat);
        item.state = 'idle';
        item.fallVel = 0;
        this.audio.play('knock', home, { gain: 0.7, refDistance: 1.0 });
        return 'staked';
      }
      item.state = 'idle';
      item.fallVel = -0.01;
      return 'dropped';
    }

    // a rocket whose motor lit in your grip: letting go IS the launch — the
    // flight integrator picks it up from right here, mid-air
    if (item.state === 'active' && item.type.kind === 'rocket') {
      return 'dropped';
    }

    // belts fly with whatever momentum the rope carries — the verlet sim
    // owns the fall and the drape, so no plant/topple logic applies
    if (item.type.kind === 'belt') {
      if (item.state !== 'active' && item.state !== 'spent') item.state = 'lying';
      return 'dropped';
    }

    const p = item.root.position;
    const groundY = terrainHeight(p.x, p.z);
    const canSettle = p.y - groundY < PLANT_MAX_HEIGHT && item.axis(_v1).y > 0.2;

    // terminal/self-running states keep their state: an erupting fountain set
    // down keeps erupting, a spent husk stays spent (never resurrect it)
    if (item.state === 'active' || item.state === 'spent') {
      if (canSettle) {
        p.y = groundY;
        this.audio.play('thud', p, { gain: 0.9, refDistance: 1.2 });
      } else {
        item.fallVel = -0.01;
      }
      return 'dropped';
    }

    if (canSettle) {
      // planting a lit one still works — brave
      p.y = groundY;
      item.state = 'planted';
      // a stick pushed into sand crunches; the thud was a crate sound
      this.audio.play('crunch', p, { gain: 0.9, refDistance: 1.2 });
      return 'planted';
    }
    item.state = 'lying';
    item.fallVel = -0.01;
    return 'dropped';
  }

  /**
   * Sweep the torch flame (a short capsule from flamePos toward flameTip)
   * against every unlit fuse. Fuse tips inside the glow radius get
   * item.fuseGlow = 0..1 (1 = touching) for the renderer to brighten;
   * inside the light radius the fuse catches.
   */
  tryIgniteNear(flamePos, flameTip = flamePos, igniterHand = null) {
    let lit = null;
    let glowMax = 0;
    for (const item of this.fireworks.items) {
      if (item.slotHome || item.isLit || item.state === 'active' || item.state === 'spent') {
        item.fuseGlow = 0;
        continue;
      }
      const fuse = item.fuseWorldPos(_v2);
      const d = segPointDist(flamePos, flameTip, fuse);
      item.fuseGlow = d < FLAME_GLOW_RADIUS ? 1 - d / FLAME_GLOW_RADIUS : 0;
      if (item.fuseGlow > glowMax) glowMax = item.fuseGlow;
      if (d < FLAME_LIGHT_RADIUS && !lit && item.ignite()) {
        lit = item;
        item.fuseGlow = 0; // the burning fuse takes over from here
        igniterHand?.pulse(0.7, 90, 2);
        // the hand HOLDING the item that just caught feels it too
        if (item.holder && item.holder !== igniterHand) item.holder.pulse?.(0.9, 140, 2);
      }
    }
    this._glowMax = glowMax;
    return lit;
  }

  updateGhost(item) {
    // plant preview under a held firework (not one already going off, and
    // not a belt — belts drape, they don't plant)
    if (!item || item.orb || item.flyer || item.isTorch || item.state === 'active' || item.type.kind === 'belt') { this.ghost.visible = false; return; }
    const p = item.root.getWorldPosition(_v1);
    const groundY = terrainHeight(p.x, p.z);
    const axis = item.axis(_v2);
    // honest ghost: stays visible, green only when this release will plant,
    // red when it's too high off the sand or held too flat
    const ok = p.y - groundY < PLANT_MAX_HEIGHT && axis.y > 0.2;
    this.ghost.visible = true;
    this.ghost.position.set(p.x, groundY + 0.02, p.z);
    this.ghost.quaternion.setFromUnitVectors(UP, terrainNormal(p.x, p.z, _v3));
    this.ghostMat.color.setHex(ok ? 0x7fff9a : 0xff4040);
    this.ghostMat.opacity = ok ? 0.55 : 0.4;
  }

  onBoom(pos, size) {
    // haptic thump scaled by proximity, on both controllers — scheduled on
    // the per-hand mixer at sound-arrival time (low priority: a grab or an
    // ignite in the same instant wins the actuator)
    const dist = this.camera.getWorldPosition(_v1).distanceTo(pos);
    const k = clamp(1.6 * size / Math.max(1, dist / 14), 0, 1);
    if (k > 0.03) {
      const delayMs = (dist / 340) * 1000;
      for (const h of this.hands) h.pulse(k, 120 + size * 120, 0, delayMs);
    }
  }

  // Only artificial locomotion observes the lift and cabin boundaries.
  walk(delta) {
    const { launch } = this.world;
    if (launch.movingFloor) launch.limitWalk(this.camera.getWorldPosition(_v4), delta);
    else this.world.camp.limitWalk(this.camera.getWorldPosition(_v4), delta);
    this.player.position.add(delta);
  }

  // Jump to a launch viewing spot, facing the rocket with the console in
  // reach. A headset needs this frame's head pose, so update() does the move.
  travel(id) {
    this.destination = id;
    this.world.launch.moveTo(id);
  }

  arrive() {
    const { spot } = this.world.launch;
    this.destination = null;
    const { xr } = this.renderer;
    if (xr.isPresenting) {
      const pose = xr.getFrame()?.getViewerPose(xr.getReferenceSpace())?.transform;
      if (!pose) return void (this.destination = spot.id);
      landRig(this.player, pose, spot.stand, spot.yaw, this.floorOffset);
    } else {
      this.player.position.copy(spot.stand);
      this.desktop?.enabled && this.desktop.arrive(spot);
    }
    this.onTeleport();
    this.audio.playFlat('tick', { gain: 0.26, rate: 1.12 });
  }

  onTeleport() {
    // A discontinuity in tracking space must not turn into a throw.
    for (const hand of this.hands) {
      for (const pose of hand._ring) pose.t = -1;
      hand._throwValid = false;
    }
    comfort.snapFlash();
  }

  update(dt, time) {
    let right;
    for (const hand of this.hands) {
      hand.readStick();
      if (hand.handedness === 'right') right = hand;
    }
    if (this.destination) this.arrive();
    this.teleportBusy = this.teleport.update(right, time);

    // torch lights fuses wherever it is (held or staked): sweep the flame
    // capsule first so fuseGlow / rumble read this frame's pose
    const torch = this.world.torch;
    const flamePos = torch.flameWorldPos(_fA);
    torch.root.getWorldQuaternion(_q1);
    const flameTip = _fB.set(0, 1, 0).applyQuaternion(_q1).multiplyScalar(0.14).add(flamePos);
    const holderHand = this.hands.find((h) => h.held === torch) ?? null;
    this.tryIgniteNear(flamePos, flameTip, holderHand);

    // in-hand feel: fuse rumble ramps toward the pop; an erupting item held
    // on rumbles flat out; the torch hand feels a fuse warming under it
    for (const h of this.hands) {
      let amp = 0;
      const it = h.held;
      if (it && !it.isTorch) {
        if (it.state === 'active') amp = 0.25;
        else if (it.fuseRemaining > 0 && it.type?.fuseTime) {
          amp = 0.05 + 0.2 * (1 - clamp(it.fuseRemaining / it.type.fuseTime, 0, 1));
        }
      }
      if (h === holderHand) amp = Math.max(amp, 0.15 * this._glowMax);
      amp = Math.max(amp, this.world.launch.rumble);
      h.setRumble(amp);
    }

    for(const item of this.world.flyers) item.update(dt,time,this);
    let heldForGhost = null;
    for (const h of this.hands) {
      h.update(dt);
      if (h.held && !h.held.isTorch) heldForGhost = h.held;
    }
    if (this.desktop) {
      this.desktop.update(dt);
      if (this.desktop.held && !this.desktop.held.isTorch) heldForGhost = this.desktop.held;
    }
    if (this.teleportBusy) heldForGhost = null;
    this.updateGhost(heldForGhost);
    // The rack outline and the glowing sand targets follow the same ray
    // used on click, including when two people-sized hands point at once.
    for (const { anchor, item } of this.world.restocker.slots) {
      const selected = item && (this.hands.some(h=>h._hoverItem===item) || this.desktop?.focus===item);
      anchor.userData.select(!!selected);
    }
    const aiming = this.hands.some(h=>placeable(h.held)) || placeable(this.desktop?.held);
    this.pads.display(!this.teleportBusy && !!aiming, this.fireworks.items);
    if (placeable(heldForGhost)) {
      const target = heldForGhost.holder?.landing;
      if (target) {
        this.ghost.position.copy(target);
        this.ghost.position.y += 0.05;
        this.ghostMat.color.setHex(0x8cffd3);
        this.ghostMat.opacity = 0.95;
      } else if (heldForGhost.holder === this.desktop) this.ghost.visible=false;
    }

    comfort.update(dt);
  }
}

// ---------------------------------------------------------------------------
// XR hand (one controller)

export class XRHand {
  constructor(index, interactions) {
    this.ix = interactions;
    const { renderer } = interactions;
    // The pointer pose is independent of the grip (and differs between
    // Touch generations). Never infer aim from the plastic model.
    this.aim = new THREE.Raycaster();
    this.pen = new SkyPen(interactions.fireworks);
    this.pointer = renderer.xr.getController(index);
    interactions.player.add(this.pointer);
    this.grip = renderer.xr.getControllerGrip(index);
    this.grip.name = `grip${index}`;
    this.palm = new THREE.Group();
    this.grip.add(this.palm);
    interactions.player.add(this.grip);
    this.held = null;
    this.gamepad = null;
    this.handedness = null;
    this.visual = null;
    this.snapReady = true;
    this.stick = new THREE.Vector2();

    // ring of recent grip poses — release differentiates it into a throw
    this._ring = [];
    for (let i = 0; i < RING_N; i++) {
      this._ring.push({ t: -1, p: new THREE.Vector3(), q: new THREE.Quaternion() });
    }
    this._ringHead = 0;
    this._throwVel = new THREE.Vector3();
    this._throwAng = new THREE.Vector3();
    this._throwValid = false;

    // grip hysteresis: events and the analog value merge into one edge;
    // release waits out a short debounce so a knuckle flutter can't launch
    // a lit rocket
    this._gripDown = false;
    this._releaseTimer = -1;

    // haptic mixer: queued one-shots by priority over an ambient rumble bed
    this._hq = [];
    this._rumble = 0;
    this._hUntil = 0;
    this._hPrio = -1;
    this._hAmp = 0;

    // hover halo state
    this._hoverItem = null;
    this._hoverPt = new THREE.Vector3();
    this.halo = null;

    this.grip.addEventListener('connected', (e) => {
      this.gamepad = e.data.gamepad ?? null;
      this._displayIndex = -1;
      this.handedness = e.data.handedness;
      if (!this.visual) {
        this.visual = buildGlove();
        this.palm.add(this.visual);
      }
      this.visual.scale.x = this.handedness === 'left' ? -1 : 1;
      for (const pose of this._ring) pose.t = -1;
    });
    this.grip.addEventListener('disconnected', () => {
      if (this.handedness === 'right') this.ix.teleport.cancel();
      this.pen.cancel();
      this.snapReady = false;
      this.gamepad = this._hoverItem = this.landing = null;
      this.painting = this._gripDown = this.triggerHeld = false;
      this._effectDown = this._showDown = this._loopDown = false;
      if (this.tag) this.tag.visible = false;
      // don't strand a held item (or the torch, or the plunger!) on a dead
      // controller — that hand could otherwise never grab again
      if (this.held) {
        this.ix.release(this.held);
        this.held = null;
      }
      if (this.plunger) {
        this.plunger.endGrab();
        this.plunger = null;
      }
      this.resetFeel();
    });
    this.grip.addEventListener('squeezestart', () => this._gripEdge(true));
    this.grip.addEventListener('squeezeend', () => this._gripEdge(false));
    // trigger also grabs — friendlier for first-time players
    this.grip.addEventListener('selectstart', () => {
      if (this.handedness === 'right' && this.ix.teleport.active) {
        this.ix.teleport.cancel();
        this.pulse(0.2, 30);
        return;
      }
      if (this.pen.active) {
        this.pen.cancel();
        this.pulse(0.18, 32);
        return;
      }
      if (!this.held) this._gripEdge(true,true);
      else if (this.held.flyer && this._ray()) {
        this.ix.release(this.held,false,_v3.copy(this.aim.ray.direction).multiplyScalar(7));
        this.held=null;
        this.triggerHeld=false;
      } else if (this.held.orb && this._ray()) {
        const drop = this.ix.world.starDrop;
        const cup = drop.aimed(this.aim.ray);
        const skip = !cup && drop.skipAim(this.aim.ray);
        if (!cup && !skip) return;
        this.ix.release(this.held, cup, skip);
        this.held = null;
        this.triggerHeld = false;
      } else if (this._gripDown && this._ray() && placeable(this.held)) {
        place(this.ix,this,sand(this.ix,this.aim.ray));
      }
    });
    this.grip.addEventListener('selectend', () => {
      this.painting = false;
      if (this.triggerHeld) this._gripEdge(false, true);
    });
  }

  /**
   * Schedule a haptic event. prio: 2 = direct touch (grab/ignite/pass),
   * 1 = ui ticks, 0 = ambient (booms). delayMs lets booms arrive with their
   * sound. The mixer in update() plays the strongest due event; call sites
   * that only pass (intensity, ms) still work.
   */
  pulse(intensity, ms, prio = 1, delayMs = 0) {
    this._hq.push({ due: performance.now() + delayMs, amp: intensity, dur: ms, prio });
  }

  /** ambient rumble bed 0..1, re-asserted every frame (0 = off) */
  setRumble(amp) {
    this._rumble = amp;
  }

  resetFeel() {
    this._hq.length = 0;
    this._rumble = 0;
    this._hUntil = 0;
    this._hPrio = -1;
    this._hAmp = 0;
    this._releaseTimer = -1;
    this._gripDown = false;
    if (this.halo) this.halo.visible = false;
    this._hoverItem = null;
  }

  // raw actuator with fallback: xr hapticActuators, else gamepad rumble
  _fireHaptic(amp, ms, prio, nowMs) {
    this._hUntil = nowMs + ms;
    this._hPrio = prio;
    this._hAmp = amp;
    const gp = this.gamepad;
    const a = clamp(amp, 0, 1);
    const act = gp?.hapticActuators?.[0];
    if (act?.pulse) {
      try { act.pulse(a, ms); return; } catch { /* unsupported */ }
    }
    const va = gp?.vibrationActuator;
    if (va?.playEffect) {
      try { va.playEffect('dual-rumble', { duration: ms, strongMagnitude: a, weakMagnitude: a * 0.6 }); } catch { /* no-op */ }
    }
  }

  _updateHaptics(nowMs) {
    const q = this._hq;
    // pick the strongest due event (priority first, then amplitude), drop
    // the rest of the due ones — that's the mix
    let win = null;
    for (let i = q.length - 1; i >= 0; i--) {
      const e = q[i];
      if (e.due > nowMs) continue;
      if (!win || e.prio > win.prio || (e.prio === win.prio && e.amp > win.amp)) win = e;
      q[i] = q[q.length - 1];
      q.pop();
    }
    if (win) {
      const activeLive = nowMs < this._hUntil;
      if (!activeLive || win.prio > this._hPrio
        || (win.prio === this._hPrio && win.amp >= this._hAmp)) {
        this._fireHaptic(win.amp, win.dur, win.prio, nowMs);
      }
    } else if (this._rumble > 0.02 && nowMs >= this._hUntil) {
      // ambient bed refreshes itself whenever nothing louder is playing
      this._fireHaptic(this._rumble, 70, -1, nowMs);
    }
  }

  // true when `item` is in the other hand and this grip isn't reaching for
  // a part clearly away from the holder — hand-offs mean grabbing the free
  // end, not fumbling at the same spot
  _stealBlocked(item, d, gripPos) {
    const holder = item.holder;
    if (!holder || holder === this || !holder.grip) return false;
    return d >= holder.grip.getWorldPosition(_v2).distanceTo(gripPos) * 0.6;
  }

  _ray() {
    if (!this.pointer.visible) return false;
    this.pointer.getWorldPosition(this.aim.ray.origin);
    this.pointer.getWorldDirection(this.aim.ray.direction).negate();
    return true;
  }

  onSqueeze(fromTrigger = false) {
    if (this.held || this.plunger) return;
    const gripPos = this.grip.getWorldPosition(_v1);

    const target = this._ray() ? pointed(this.ix,this.aim) : null;
    if ((fromTrigger && target?.exit) ||
        this.ix.world.exitBoard.getWorldPosition(_v2).distanceTo(gripPos) < 0.32) {
      this.pulse(0.5,80,2);
      this.ix.onExit?.();
      return;
    }
    const reach = this._consoleHandle(gripPos, target);
    if (reach) {
      if (reach.beginGrab(gripPos)) {
        this.plunger = reach;
        this.triggerHeld = fromTrigger;
        this.pulse(0.4, 50, 2);
      } else {
        reach.refuse();
        this.pulse(0.25, 40, 2);
        this.pulse(0.25, 40, 2, 110);
      }
      return;
    }
    if (fromTrigger && target?.radio) {
      this.pulse(this.ix.world.visitors.call() ? .65 : .14,65,1);
      return;
    }
    if (fromTrigger && target?.payload) {
      this.ix.world.launch.console.select(target.payload);
      this.pulse(0.35, 40, 2);
      return;
    }
    if (fromTrigger && target?.travel) {
      this.pulse(0.4, 60, 2);
      this.ix.travel(target.travel);
      return;
    }
    if (fromTrigger && canLight(target?.item)) {
      if (target.item.ignite()) this.pulse(0.65,95,2);
      return;
    }
    let best = null, bestD = GRAB_RADIUS;
    for (const item of this.ix.grabbables()) {
      const d = grabDistance(item, gripPos);
      if (d >= bestD) continue;
      if (this._stealBlocked(item, d, gripPos)) continue;
      best = item; bestD = d;
    }

    // a detonator's T-handle competes on distance like anything else — a
    // belt draped over the box must still be grabbable — and only one hand
    // can own a plunger at a time
    for (const det of this.ix.world.handles ?? []) {
      if (det.grabbed) continue;
      const detD = det.barWorldPos(_v2).distanceTo(gripPos);
      if (detD < 0.17 && detD < bestD && det.beginGrab()) {
        this.plunger = det;
        this.triggerHeld = fromTrigger;
        this.pulse(0.4, 50, 2);
        return;
      }
    }

    const distant = !best && target?.item;
    if (distant) best = target.item;
    if (best) {
      // hand-to-hand pass: the donor feels it leave, the paper rustles
      for (const h of this.ix.hands) {
        if (h !== this && h.held === best) {
          h.pulse(0.5, 70, 2);
          h._releaseTimer = -1;
          h.held = null;
          best.holder = null;
          this.ix.audio.play('rustle', grabCenter(best, _v2), { gain: 0.8, refDistance: 0.8 });
        }
      }
      alignPalm(this.palm, this.grip, this.pointer);
      if (this.ix.grab(best, this.palm, this, _v3.copy(gripPos))) {
        this.held = best;
        if (!best.orb && !best.flyer) pickupPose(best, this.palm, this.ix.camera, !distant);
        this.triggerHeld = fromTrigger;
        this.pulse(0.35, 45, 2);
      }
    } else {
      if (fromTrigger && this.ix.director && this._aimLaunch(false)) {
        this.painting = true;
        return;
      }
      // Only a free Grip pointing into open sky can start a drawing.
      if (!fromTrigger && !this.painting && !this.ix.teleportBusy && this._ray() &&
          this.pen.begin(this.ix.camera.getWorldPosition(_v2), this.aim.ray.direction,
            EFFECTS[this.ix.director.index])) {
        this.pulse(0.24, 45);
        return;
      }
      // closed on air: soft double tick so the miss is felt, not guessed
      this.pulse(0.1, 20, 1);
      this.pulse(0.1, 20, 1, 90);
    }
  }

  // A hand at the lever or stick always means the lever or stick, whatever
  // the pointer happens to cross behind it. Only a firework in reach wins.
  _consoleHandle(gripPos, target) {
    const near = this.ix.world.launch?.console.near(gripPos);
    if (!near) return target?.handle ?? null;
    const d = near.barWorldPos(_v2).distanceTo(gripPos);
    return this.ix.grabbables().some((item) => !item.holder && grabDistance(item, gripPos) < Math.min(d, GRAB_RADIUS)) ? null : near;
  }

  _aimLaunch(repeat) {
    const dir = this.pointer.getWorldDirection(_v2).negate();
    if (dir.y < -0.05 || !this.pointer.visible) return false;
    if (!this.ix.director.launch(this.ix.camera.getWorldPosition(_v1), dir, this, repeat)) return false;
    this.pulse(0.35, 55, 1);
    return true;
  }

  // A small transient legend follows each hand. Once it fades the ring
  // keeps the selected color, leaving the view of the sky unobstructed.
  _updateDirector(gp,dt) {
    const director = this.ix.director;
    if (!director || !this.visual) return;
    const right = this.handedness === 'right';
    const change = !!gp.buttons?.[4]?.pressed;
    const loop = !right && !!gp.buttons?.[5]?.pressed;
    const show = right && !!gp.buttons?.[5]?.pressed;
    const row = canLight(this._hoverItem) && this._hoverItem.state==='planted' && readyCount(this.ix)>1;
    if (change && !this._effectDown && row) {
      lightRow(this.ix,item=>item.ignite());
      this.pulse(0.5,85);
    } else if (change && !this._effectDown) {
      director.index = (director.index + (right ? 1 : EFFECTS.length-1)) % EFFECTS.length;
      this.pulse(0.22,30);
    }
    if (show && !this._showDown) {
      director.toggleShow();
      this.pulse(0.45,80);
    }
    if (loop && !this._loopDown) {
      director.toggleLoop();
      this.pulse(0.4,65);
    }
    const rate = !right && !!gp.buttons?.[3]?.pressed;
    if (rate && !this._rateDown) {
      this.ix.onRate?.();
      this.pulse(0.3, 45);
    }
    this._rateDown = rate;
    this._loopDown = loop;
    this._effectDown = change;
    this._showDown = show;
    if (this.painting && !this.held && !this.plunger) this._aimLaunch(true);
    const focus = this._hoverItem;
    const teleport = right && this.ix.teleport.active ? this.ix.teleport : null;
    const cue = teleport ? (!teleport.valid ? 'Choose another spot' : teleport.pinned ? 'Point to face' : 'Twist to turn') :
      this.pen.active ? 'Skywriting' :
      !this.held && !this.plunger && this.ix.world.flyers.some(f=>f.boom && f.state==='air' && f.returning) ? 'Hand up to catch' :
      this.held?.flyer ? (this.held.boom ? 'Boomerang' : 'Sunbird jet') :
      this.held?.orb ? (this.overCup ? 'Release to launch' : this.held.design.name + ' · Toss') :
      this._overHandle ? this._overHandle.cue :
      this._overSpot ? SPOT_NAMES[this._overSpot] ?? this._overSpot : this._overExit ? 'EXIT' : placeable(this.held) ? this.held.design.name : focus ? actionFor(focus) : null;
    if (this._displayIndex !== director.index || this._displayMode !== director.mode || this._lastCue !== cue || this._row !== row) {
      this._row = row;
      this._lastCue = cue;
      if(cue==='Hand up to catch') this.pulse(.22,40,1);
      if (!this.tag) {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 152;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        this.tag = new THREE.Sprite(new THREE.SpriteMaterial({map:tex,depthWrite:false,toneMapped:false}));
        this.tag.scale.set(0.17,0.05,1);
        this.palm.add(this.tag);
      }
      const effect = EFFECTS[director.index];
      this.visual.indicator.set(effect.a);
      const tex = this.tag.material.map;
      const ctx = tex.image.getContext('2d');
      ctx.clearRect(0,0,512,152);
      ctx.fillStyle = '#0a1022ec';
      ctx.beginPath();
      ctx.roundRect(0,0,512,152,32);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffdb99';
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText(cue || effect.name,256,65,490);
      ctx.fillStyle = 'white';
      ctx.font = '36px sans-serif';
      const action = director.mode === 'idle' ? 'Record' : director.mode === 'recording' ? 'Loop' : 'Stop';
      const label = teleport ? (teleport.valid ? (teleport.pinned ? 'Release stick to go' : 'Grip pins • Release to go') : 'Trigger cancels') :
        this.pen.active ? 'Release to fire • Trigger cancels' :
        cue==='Hand up to catch' ? 'Boomerang returning' :
        this.held?.flyer ? 'Throw or tap Trigger' :
        this.held?.orb ? (this.overCup ? 'Star Drop' : 'Cup or lake • Trigger to toss') :
        this._overSpot === 'Tune radio' ? 'Trigger to tune' : this._overSpot ? (SPOT_NAMES[this._overSpot] ? 'Trigger to go there' : 'Trigger to load') :
        this._overExit ? 'Trigger to leave' :
        placeable(this.held) ? 'Aim down • Trigger to plant' :
        row ? 'Trigger • '+(right?'A':'X')+'  Light all' : focus ?
        (canLight(focus) ? 'Trigger to light' : 'Grip to take') :
        right ? '↑ Travel   A Next   B Show' : 'X Back   Y ' + action + '   Grip Draw';
      ctx.fillText(label,256,121,490);
      tex.needsUpdate = true;
      this.tag.position.set((right ? 1 : -1)*.092,-.11,.009);
      this._displayTime = this._displayIndex === -1 ? 7 : 2.4;
      this._displayIndex = director.index;
      this._displayMode = director.mode;
    }
    if (cue) this._displayTime = 1;
    this._displayTime -= dt;
    this.tag.visible = this._displayTime > 0 && (teleport || !this.held || this.held.orb || this.held.flyer || placeable(this.held)) && !this.plunger;
    this.tag.material.opacity = clamp(this._displayTime*3,0,1);
  }

  // merged grip edge from squeeze events, the trigger, and the analog value.
  // engaging cancels a pending release (that's the flutter save); letting go
  // only debounces slow releases, so a fast toss leaves at the wrist.
  _gripEdge(down, fromTrigger = false) {
    if (down) {
      this._releaseTimer = -1;
      if (!fromTrigger) {
        if (this._gripDown) return;
        this._gripDown = true;
        if (this.handedness === 'right' && this.ix.teleport.active) {
          this.ix.teleport.pin();
          return;
        }
      }
      if (!this.held && !this.plunger) this.onSqueeze(fromTrigger);
    } else {
      if (!fromTrigger) this._gripDown = false;
      if (!fromTrigger && this.pen.active) {
        if (!this._ray() || this.ix.teleportBusy) this.pen.cancel();
        else {
          this.pen.draw(this.aim.ray.direction);
          if (this.pen.finish(this.ix.director)) this.pulse(0.62,75,2);
        }
        return;
      }
      if (this.plunger) { this.onRelease(); return; }
      if (!this.held || this._releaseTimer >= 0) return;
      this._snapshotThrow();
      // A toss starts at the release pose. Waiting for grip debounce
      // moves the ball past the rim on a fast underhand swing.
      const swinging = this._throwValid && this._throwVel.lengthSq() > 1.5 ** 2;
      if (this.held.orb || this.held.flyer || swinging) this._confirmRelease();
      else this._releaseTimer = RELEASE_DEBOUNCE;
    }
  }

  onRelease() {
    // immediate path (plunger hand-back, disconnects) — held releases from
    // the grip go through _gripEdge's debounce instead
    if (this.plunger) {
      this.plunger.endGrab();
      this.plunger = null;
      this.triggerHeld = false;
      return;
    }
    if (!this.held) return;
    this._snapshotThrow();
    this._confirmRelease();
  }

  _confirmRelease() {
    this._releaseTimer = -1;
    const item = this.held;
    if (!item) return;
    const aimed = item.orb && this._ray() && this.ix.world.starDrop.aimed(this.aim.ray);
    const result = this.ix.release(item, aimed, this._throwValid ? this._throwVel : null);
    // a drop carries the hand's momentum (the integrator treats a missing
    // vel as the legacy straight drop, so this is always safe to set)
    if (result === 'dropped' && this._throwValid) {
      item.vel = (item.vel ?? new THREE.Vector3()).copy(this._throwVel);
      item.angVel = (item.angVel ?? new THREE.Vector3()).copy(this._throwAng);
    }
    if (result === 'planted') this.pulse(0.5, 60, 2);
    if (result === 'staked') this.pulse(0.4, 70, 2);
    this.held = null;
    this.triggerHeld = false;
  }

  // differentiate the pose ring into world-space linear + angular velocity
  _snapshotThrow() {
    this._throwValid = false;
    const ring = this._ring;
    const newest = ring[(this._ringHead + RING_N - 1) % RING_N];
    if (newest.t < 0) return;
    let oldest = newest;
    for (let i = 2; i <= RING_N; i++) {
      const e = ring[(this._ringHead + RING_N - i) % RING_N];
      const elapsed = newest.t - e.t;
      if (e.t < 0 || elapsed > 0.2 || (elapsed > THROW_WINDOW && oldest !== newest)) break;
      oldest = e;
    }
    const span = newest.t - oldest.t;
    const facing = this.ix.player.quaternion;
    if (span < 0.004) {
      if (!this.grip.hasLinearVelocity) return;
      this._throwVel.copy(this.grip.linearVelocity).clampLength(0,14).applyQuaternion(facing);
      this._throwAng.set(0,0,0);
      this._throwValid = true;
      return;
    }
    // Work in tracking space, then turn the result once. A snap turn,
    // teleport or walking stick motion should never kick the object.
    this._throwVel.subVectors(newest.p, oldest.p).multiplyScalar(1.15 / span).applyQuaternion(facing);
    const sp = this._throwVel.length();
    if (sp > 14) this._throwVel.multiplyScalar(14 / sp); // tracking-glitch guard
    // angular velocity from the quaternion delta over the same window
    _qA.copy(oldest.q).invert().premultiply(newest.q);
    let w = clamp(_qA.w, -1, 1);
    if (w < 0) { _qA.x = -_qA.x; _qA.y = -_qA.y; _qA.z = -_qA.z; w = -w; }
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    const ang = 2 * Math.acos(w);
    if (s > 1e-4 && ang > 1e-4) {
      this._throwAng.set(_qA.x / s, _qA.y / s, _qA.z / s)
        .multiplyScalar(Math.min(ang / span, 25)).applyQuaternion(facing);
    } else {
      this._throwAng.set(0, 0, 0);
    }
    this._throwValid = true;
  }

  _ensureHalo() {
    if (this.halo) return;
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: haloTexture(), color: 0xffe9b8, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
    }));
    this.halo.renderOrder = 9998;
    this.halo.scale.setScalar(0.08);
    this.ix.scene.add(this.halo);
  }

  // per-frame reach preview: the same candidate query onSqueeze runs, a bit
  // wider — halo at the grab point, tick when the candidate changes
  _updateHover() {
    const aiming=this._ray();
    const starDrop = this.ix.world.starDrop;
    const over = !!this.held?.orb && ((aiming && starDrop.aimed(this.aim.ray)) ||
      starDrop.over(this.held.root.getWorldPosition(_v2)));
    if (over && !this.overCup) this.pulse(0.25, 25, 1);
    this.overCup = over;
    this.landing=aiming && placeable(this.held) ? sand(this.ix,this.aim.ray) : null;
    this._overExit=false;
    this._overSpot=this._overHandle=null;
    if (this.ix.teleportBusy || this.pen.active || this.held || this.plunger) {
      if (this.halo) this.halo.visible = false;
      this._hoverItem = null;
      return;
    }
    const gripPos = this.grip.getWorldPosition(_v1);
    let best = null, bestD = HOVER_RADIUS;
    for (const item of this.ix.grabbables()) {
      const d = grabDistance(item, gripPos, _v4);
      if (d >= bestD) continue;
      if (this._stealBlocked(item, d, gripPos)) continue;
      best = item; bestD = d;
      this._hoverPt.copy(_v4);
    }
    const target=aiming ? pointed(this.ix,this.aim) : null;
    this._overExit=!!target?.exit;
    this._overHandle=this._consoleHandle(this.grip.getWorldPosition(_v1), target);
    this._overSpot=this._overHandle ? null : target?.radio ? 'Tune radio' : target?.travel ?? target?.payload ?? null;
    if (this._overSpot || this._overHandle) best = null;
    if (!best && target?.item) {
      best=target.item;
      bestD=0.04;
      this._hoverPt.copy(target.point);
    }
    if (best !== this._hoverItem) {
      // Passing a boundary should feel like a single detent, even when
      // tracking noise alternates between adjacent rockets.
      if (best && performance.now() >= (this._nextHoverTick ?? 0)) {
        this._nextHoverTick = performance.now() + 110;
        this.pulse(0.12, 12, 1);
      }
      this._hoverItem = best;
    }
    if (best || this._overExit || this._overSpot || this._overHandle) {
      if (this._overExit || this._overSpot) this._hoverPt.copy(target.point);
      if (this._overHandle) this._overHandle.barWorldPos(this._hoverPt);
      this._ensureHalo();
      const k = 1 - bestD / HOVER_RADIUS;
      this.halo.visible = true;
      this.halo.position.copy(this._hoverPt);
      this.halo.material.opacity = 0.18 + 0.4 * k;
      this.halo.scale.setScalar(0.06 + 0.035 * k);
    } else if (this.halo) {
      this.halo.visible = false;
    }
  }

  readStick() {
    const axes = this.gamepad?.axes;
    // WebXR reserves the first two entries for a trackpad. Runtimes
    // without placeholders may deliver the thumbstick there instead.
    if (axes?.[2] || axes?.[3]) this.stick.set(axes[2] ?? 0, axes[3] ?? 0);
    else this.stick.set(axes?.[0] ?? 0, axes?.[1] ?? 0);
  }

  update(dt) {
    alignPalm(this.palm, this.grip, this.pointer);
    // record the grip pose for throw velocity (cheap, runs even off-stick)
    const rec = this._ring[this._ringHead];
    this._ringHead = (this._ringHead + 1) % RING_N;
    rec.t = performance.now() * 0.001;
    rec.p.copy(this.grip.position);
    rec.q.copy(this.grip.quaternion);

    if (this.plunger) this.plunger.dragTo(this.grip.getWorldPosition(_v1), this);
    if (this.held && this.held.holder !== this) {
      this.held = null; // stolen
      this._releaseTimer = -1;
    }

    // pending release: confirm once the debounce runs out un-regripped
    if (this._releaseTimer >= 0) {
      this._releaseTimer -= dt;
      if (this._releaseTimer < 0) this._confirmRelease();
    }

    this._updateHaptics(performance.now());

    const gp = this.gamepad;
    if (!gp) {
      if (this.halo) this.halo.visible = false;
      return;
    }

    // analog grip hysteresis: engage above 0.6, let go below 0.25 — event
    // runtimes hit the same edge via squeezestart/squeezeend
    const gb = gp.buttons?.[1];
    if (gb) {
      const v = typeof gb.value === 'number' ? gb.value : (gb.pressed ? 1 : 0);
      if (v > 0.6 && !this._gripDown) this._gripEdge(true);
      else if (v < 0.25 && this._gripDown) this._gripEdge(false);
    }

    if (this.pen.active) {
      if (this.ix.teleportBusy || !this._ray() || this.ix.renderer.xr.getSession()?.visibilityState !== 'visible') {
        this.pen.cancel();
      } else this.pen.draw(this.aim.ray.direction);
    }
    flexGlove(this.visual, this.held, this.plunger, gp, dt);
    this._updateHover();
    this._updateDirector(gp,dt);

    const ix = this.ix;
    if (ix.teleportBusy || this.pen.active) return;
    const { x: ax, y: ay } = this.stick;
    if (this.handedness === 'left') {
      // head-relative smooth locomotion
      const mag = Math.min(1, Math.hypot(ax, ay));
      if (mag > 0.12) {
        const cam = ix.camera;
        _v1.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(_q1));
        _v1.y = 0; _v1.normalize();
        _v2.crossVectors(_v1, UP).negate(); // left
        const speed = 3.0;
        ix.walk(_v1.multiplyScalar(-ay).addScaledVector(_v2, -ax).multiplyScalar(speed * dt));
        comfort.setLocomotion(mag);
      }
    } else if (this.handedness === 'right') {
      // snap turn
      if (Math.abs(ax) > 0.6 && Math.abs(ax) > Math.abs(ay) && this.snapReady) {
        this.snapReady = false;
        const angle = -Math.sign(ax) * Math.PI / 6;
        // rotate the rig around the head position so the world doesn't slide
        const head = ix.camera.getWorldPosition(_v1);
        ix.player.position.sub(head);
        ix.player.position.applyAxisAngle(UP, angle);
        ix.player.position.add(head);
        ix.player.rotateY(angle);
        comfort.snapFlash();
        this.pulse(0.25, 30, 1);
        ix.audio.playFlat('tick', { gain: 0.18, rate: 1.5 });
      } else if (this.stick.lengthSq() < 0.25 ** 2) {
        this.snapReady = true;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Desktop and touch share a world ray. A drag looks around and a tap
// interacts with the object under the finger, independent of pointer lock.
export class DesktopControls {
  constructor(ix) {
    this.ix = ix;
    this.enabled = false;
    this.yaw = this.pitch = this.tilt = 0;
    this.keys = new Set();
    this.held = null;
    this.raycaster = new THREE.Raycaster();
    this.cursor = new THREE.Vector2();
    this.handAnchor = new THREE.Object3D();
    ix.camera.add(this.handAnchor);
    this.hud = document.querySelector('#hud');
    this.panel = document.querySelector('#camp-ui');
    this.volley = document.querySelector('#light-row');
    this.canvas = ix.renderer.domElement;
    document.querySelector('#camp-exit').onclick = () => ix.onExit();
    document.querySelector('#face-stand').onclick = () => this.faceStand();
    this.volley.onclick = () => this.lightRow();
    document.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      this.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'KeyE') this.toggleGrab();
      if (e.code === 'KeyF') this.quickRocket();
      if (e.code === 'KeyR') this.faceStand();
      if (e.code === 'KeyL') this.lightRow();
      if (e.code === 'Escape') ix.onExit();
    });
    document.addEventListener('keyup', (e) => this.keys.delete(e.code));
    const reset = () => {
      this.keys.clear();
      this.drag = null;
    };
    window.addEventListener('blur', reset);
    const aim = (e) => {
      this.hasPointer = true;
      this.cursor.set((2 * e.clientX) / innerWidth - 1, 1 - (2 * e.clientY) / innerHeight);
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.button !== 0) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      aim(e);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      aim(e);
      const drag = this.drag;
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      this.atStand = false;
      this.follow = null;
      this.yaw -= dx * 0.0048;
      this.pitch = clamp(this.pitch - dy * 0.0048, -1.5, 1.53);
      drag.x = e.clientX;
      drag.y = e.clientY;
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const clicked = !this.drag.moved;
      this.drag = null;
      aim(e);
      if (this.enabled && clicked) this.primaryAction();
    });
    this.canvas.addEventListener('pointercancel', reset);
    this.canvas.addEventListener('lostpointercapture', reset);
    this.canvas.addEventListener('wheel', (e) => {
      if (this.enabled && placeable(this.held))
        this.tilt = clamp(this.tilt + Math.sign(e.deltaY) * 0.08, -0.9, 0.9);
    });
  }

  watchLaunch() {
    this.follow = { launch: true, until: Infinity };
    this.atStand = false;
  }

  arrive(spot) {
    this.atStand = false;
    this.yaw = spot.yaw;
    this.pitch = spot.id === 'ship' ? 0 : spot.id === 'camp' || spot.id === 'ridge' ? 0.1 : 0.32;
    this.follow = this.ix.world.launch.busy ? { launch: true, until: Infinity } : null;
    this.syncView();
  }

  faceStand() {
    this.follow = null;
    this.ix.world.launch.moveTo('camp');
    // Keep both the shelf and planting area in reach when the screen
    // narrows. Back away along the view heading, including on tablets.
    const { camera, player } = this.ix;
    camera.fov = 74 + 14 * clamp((1.45 - camera.aspect) / 0.65, 0, 1);
    camera.updateProjectionMatrix();
    const extent = camera.aspect * Math.tan((camera.fov * Math.PI) / 360);
    const back = clamp((1 / extent - 0.87) * 2.45, 0, 3.94);
    this.pitch = -0.204 + 0.029 * back;
    this.yaw = .17 - .026 * back;
    player.position.set(-0.4, 0, 2.44 + back);
    this.cursor.set(0, 0);
    this.atStand = true;
    this.positionHand();
    this.hasPointer = false;
    this.syncView();
  }
  positionHand() {
    const { camera } = this.ix;
    const span = camera.aspect * 0.85 * Math.tan((camera.fov * Math.PI) / 360);
    this.handAnchor.position.set(-Math.min(span * 0.64, 0.66), -0.29, -0.85);
    this.handAnchor.rotation.y = Math.atan2(-this.handAnchor.position.x, 0.85);
  }
  syncView() {
    const { player, camera } = this.ix;
    player.rotation.y = this.yaw;
    camera.rotation.set(this.pitch, 0, 0, 'YXZ');
    player.updateMatrixWorld();
  }
  enable() {
    this.enabled = true;
    this.panel.hidden = false;
    this.hud.style.display = 'block';
    this.faceStand();
  }
  resize() {
    if (this.atStand) this.faceStand();
    else this.positionHand();
  }
  disable() {
    this.enabled = false;
    this.ix.rowSequence = (this.ix.rowSequence ?? 0) + 1;
    this.drag = this.focus = this.landing = this.follow = null;
    this.keys.clear();
    this.panel.hidden = true;
    this.canvas.style.cursor = '';
    this.hud.style.display = 'none';
  }
  target() {
    this.raycaster.setFromCamera(this.cursor, this.ix.camera);
    const pick = pointed(this.ix, this.raycaster);
    if (pick) return pick;
    for (const det of this.ix.world.handles) {
      const hit = this.raycaster.intersectObject(det.root, true)[0];
      if (hit && hit.distance < 5) return { det };
    }
    return null;
  }
  toggleGrab(hit) {
    if (this.held) {
      const item = this.held;
      const result = this.ix.release(item);
      if (result === 'dropped' && !item.isTorch) {
        item.vel = this.ix.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(2);
        item.angVel = new THREE.Vector3().crossVectors(item.vel, UP).normalize().multiplyScalar(3);
      }
      this.held = null;
      this.tilt = 0;
      return result;
    }
    hit ??= this.target();
    if (hit?.item && this.ix.grab(hit.item, this.handAnchor, this, hit.point)) {
      this.held = hit.item;
      const h = this.held.type?.kind === 'rocket' ? this.held.grabY - 0.055 : this.held.grabY;
      this.held.root.position.set(0, -h, 0);
      this.held.root.quaternion.identity();
      this.follow = null;
    }
  }
  primaryAction() {
    const hit = this.target();
    if (hit?.exit) {
      this.ix.onExit();
      return;
    }
    if (this.held?.flyer) {
      const item=this.held;
      const v=_v3.copy(this.raycaster.ray.direction);
      v.y=Math.max(v.y,.085);
      this.ix.release(item,false,v.normalize().multiplyScalar(7));
      this.held=null;
      this.follow={item,until:this.ix.fireworks.time+(item.boom?3.7:6.6)};
      return;
    }
    if (this.held?.orb) {
      const drop = this.ix.world.starDrop;
      const cup = drop.aimed(this.raycaster.ray);
      const skip = !cup && drop.skipAim(this.raycaster.ray);
      if (cup || skip) {
        const item = this.held;
        this.follow = {
          item, skip: !cup, until: this.ix.fireworks.time + (cup ? 6.4 : 7.5),
          yaw: this.yaw, pitch: this.pitch, atStand: this.atStand,
        };
        if (this.ix.release(item, cup, skip) === 'air') this.follow = null;
        this.held = null;
      } else this.toggleGrab();
      return;
    }
    if (!this.held && hit?.radio) {
      this.ix.world.visitors.call();
      return;
    }
    if (!this.held && hit?.payload) {
      this.ix.world.launch.console.select(hit.payload);
      return;
    }
    if (!this.held && hit?.travel) {
      this.ix.travel(hit.travel);
      return;
    }
    if (!this.held && hit?.det) {
      hit.det.autoPlunge();
      if (this.ix.world.launch.busy) this.watchLaunch();
      return;
    }
    if (canLight(hit?.item) && (!this.held || this.held.isTorch)) {
      this.light(hit.item);
      return;
    }
    if (!this.held) {
      this.toggleGrab(hit);
      return;
    }
    if (!placeable(this.held)) {
      this.toggleGrab();
      return;
    }
    if (place(this.ix, this, sand(this.ix, this.raycaster.ray), this.tilt, this.yaw)) this.tilt = 0;
  }
  followLaunch(item, dir) {
    if (this.follow?.item === item) this.follow.dir = dir;
  }
  light(item) {
    if (!item.ignite()) return;
    if (['rocket', 'cake', 'fountain'].includes(item.type.kind)) {
      this.follow = { item, until: this.ix.fireworks.time + item.type.fuseTime + (item.type.duration ?? 9) };
    }
  }
  lightRow() {
    lightRow(this.ix, (item) => this.light(item));
  }

  quickRocket() {
    // sandbox shortcut: a lit rocket appears planted a few meters ahead
    if ((this._qrCd ?? 0) > 0) return; // held F must not carpet-bomb the dunes
    this._qrCd = 0.5;
    const ix = this.ix;
    const dir = _v1.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const pos = ix.player.position.clone().addScaledVector(dir, randRange(4.5, 8));
    pos.x += randRange(-2, 2);
    pos.z += randRange(-2, 2);
    clearArch(pos.x, pos.z, { position: pos });
    pos.y = terrainHeight(pos.x, pos.z);
    const item = ix.fireworks.createItem(
      randPick(['rocketSmall', 'rocketMed', 'rocketLarge', 'rocketGrand', 'cake'])
    );
    item.root.position.copy(pos);
    item.root.rotateOnWorldAxis(
      _v2.set(randRange(-1, 1), 0, randRange(-1, 1)).normalize(),
      randRange(0, 0.25)
    );
    item.state = 'planted';
    item.ignite();
  }

  update(dt) {
    if (!this.enabled) return;
    const ix = this.ix;
    if (this.follow) {
      const { item, until } = this.follow;
      const remaining = until - ix.fireworks.time;
      if (this.follow.launch) {
        const { launch } = ix.world;
        if (!launch.busy || launch.onboard || launch.state === 'stacking') this.follow = null;
        else {
          const d = launch.focus(_v1).sub(ix.camera.getWorldPosition(_v2));
          const turn = Math.atan2(-d.x, -d.z) - this.yaw;
          const k = 1 - Math.exp(-dt * 2.2);
          this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
          this.pitch += (clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.1, 1.35) - this.pitch) * k;
        }
      } else if (remaining <= 0) {
        if (item.orb) {
          this.yaw = this.follow.yaw;
          this.pitch = this.follow.pitch;
          this.atStand = this.follow.atStand;
        }
        this.follow = null;
      } else if (item.orb && this.follow.dir) {
        // Ease back to the view where the ball was loaded. Never move
        // the player, and let a drag or walk interrupt either leg.
        this.atStand = false;
        const { dir, yaw, pitch } = this.follow;
        const returning = remaining < 1.2;
        const k = 1 - Math.exp(-dt * 4.8);
        const turn = (returning ? yaw : Math.atan2(-dir.x, -dir.z)) - this.yaw;
        this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
        this.pitch += ((returning ? pitch : this.follow.skip ? (remaining > 4.6 ? 0.08 : 0.33) : 0.64) - this.pitch) * k;
      } else if (item.flyer && item.state==='air') {
        this.atStand=false;
        const d=_v1.copy(item.root.position).sub(ix.camera.getWorldPosition(_v2));
        const k=1-Math.exp(-dt*3.6);
        const turn=Math.atan2(-d.x,-d.z)-this.yaw;
        if(d.lengthSq()>9){
          this.yaw+=Math.atan2(Math.sin(turn),Math.cos(turn))*k;
          this.pitch+=(Math.atan2(d.y,Math.hypot(d.x,d.z))-this.pitch)*k;
        }
      } else if (item.state === 'active' && ix.fireworks.items.has(item)) {
        this.atStand = false;
        // Desktop spectator only. The headset always stays under head tracking.
        const d = _v1.copy(item.root.position).sub(ix.camera.getWorldPosition(_v2));
        const elev = Math.atan2(d.y + 0.8, Math.hypot(d.x, d.z));
        const pitch = item.type.kind === 'cake' ? 1.23 :
          item.type.kind === 'fountain' ? Math.atan2(d.y + 2.34, Math.hypot(d.x, d.z)) : Math.max(-0.13, elev);
        const turn = Math.atan2(-d.x, -d.z) - this.yaw;
        const k = 1 - Math.exp(-dt * 5);
        this.pitch += (pitch - this.pitch) * k;
        if (elev < 1.35) this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
      }
    }
    this._qrCd = Math.max(0, (this._qrCd ?? 0) - dt);
    if (placeable(this.held)) this.held.root.quaternion.setFromAxisAngle(RIGHT, -this.tilt);
    const speed = this.keys.has('ShiftLeft') ? 7 : 3.4;
    _v1.set(
      Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')),
      0,
      Number(this.keys.has('KeyS')) - Number(this.keys.has('KeyW'))
    );
    if (_v1.lengthSq() > 0) {
      this.follow = null;
      this.atStand = false;
      ix.walk(_v1.normalize().applyAxisAngle(UP, this.yaw).multiplyScalar(speed * dt));
    }
    this.syncView();
    const hit = this.hasPointer ? this.target() : null;
    this.focus = this.held ? null : hit?.item;
    this.overCup = this.hasPointer && !!this.held?.orb && ix.world.starDrop.aimed(this.raycaster.ray);
    this.landing = this.hasPointer && placeable(this.held) ? sand(ix, this.raycaster.ray) : null;
    this.canvas.style.cursor = this.drag?.moved ? 'grabbing' : hit || this.landing || this.overCup ? 'pointer' : 'grab';
    const count = readyCount(ix);
    this.volley.hidden = count < 2;
    let msg = 'Choose a firework · Drag to look around';
    if (hit?.exit) msg = 'Exit to menu';
    else if (hit?.payload) msg = 'Load ' + hit.payload;
    else if (!this.held && hit?.radio) msg = 'Tune the radio · Look over the lake';
    else if (hit?.travel) msg = 'Go to: ' + SPOT_NAMES[hit.travel];
    else if (this.held?.flyer) msg = actionFor(this.held)+' · Tap the sky to throw · E to put down';
    else if (this.held?.orb) msg = this.held.design.name + ' · Tap the cup to launch or the lake to skip';
    else if (this.held?.isTorch) msg = 'Torch · Touch a fuse or tap a firework';
    else if (this.held?.beltPts) msg = 'Crackers · Tap to toss, then tap to light';
    else if (this.held) msg = this.held.design.name + ' · Tap a gold ring or the sand to plant';
    else if (hit?.item?.orb) msg = 'Take ' + hit.item.design.name + ' · Star Drop';
    else if (hit?.item)
      msg = hit.item.isLit
        ? actionFor(hit.item)
        : canLight(hit.item)
          ? 'Tap to light ' + hit.item.design.name
          : 'Take ' + actionFor(hit.item);
    else if (hit?.det?.label) msg = hit.det.label;
    else if (hit?.det) msg = hit.det.armed ? 'Start the show' : 'Show in progress';
    else if (this.follow) msg = 'Following the launch · Drag to take control';
    else if (count) msg = 'Tap a planted firework to light it';
    if (this.hud.textContent !== msg) this.hud.textContent = msg;
  }
}
