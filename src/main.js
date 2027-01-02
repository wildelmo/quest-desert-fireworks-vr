// Bootstrap: renderer, scene, player rig, system wiring, XR session and the
// frame loop. Also a ?demo=1 mode that plants and lights fireworks on its
// own — used for automated screenshots and nice for spectating.

import * as THREE from 'three';
import { terrainHeight, TERRAIN_SIZE } from './terrain.js';
import { ParticlePool } from './particles.js';
import { AudioEngine } from './audio.js';
import { FireworksSystem } from './fireworks.js';
import { createWorld } from './world.js';
import { Interactions, XRHand, DesktopControls } from './input.js';
import { WIND } from './wind.js';
import { clearArch } from './echo-shore.js';
import { randRange, randPick, clamp } from './utils.js';
import { Conductor, setupStage } from './conductor.js';
import { titleScene } from './title.js';
import { FrameMetrics } from './frame-metrics.js';
import { XRLighting, XRFramePacing, WristRate } from './xr-performance.js';

const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------------------
// renderer / scene / rig

const canvas = document.createElement('canvas');
canvas.addEventListener('webglcontextcreationerror', () => {
  document.querySelector('#error').textContent =
    'This scene needs WebGL 2. Enable hardware acceleration or try a different browser.';
  document.querySelector('#actions').hidden = true;
  document.querySelector('#utilities').hidden = true;
});
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.xr.enabled = true;
// Render at 80% per dimension on headsets. Start with full peripheral
// detail and lower it only during sustained missed frames.
const scale = parseFloat(params.get('xrScale'));
const xrScale = Number.isFinite(scale) ? clamp(scale, 0.6, 1.2) : 0.8;
renderer.xr.setFramebufferScaleFactor(xrScale);
const foveation = parseFloat(params.get('foveation'));
const pacing = new XRFramePacing(renderer.xr, Number.isFinite(foveation) ? clamp(foveation, 0, 1) : null);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
// real moon shadows over the campsite (?shadows=0 to opt out on weak GPUs);
// the shadow frustum is a tight box around the play area, so the extra pass
// only redraws the campsite props
if (params.get('shadows') !== '0') {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}
// Dynamic shadow maps cost an extra scene pass and per-pixel filtering.
// Keep them on desktop; immersive VR prioritizes steady frame delivery.
// Moonlight and burst lighting remain. ?shadows=1 explicitly restores them.
renderer.xr.addEventListener('sessionstart', () => {
  renderer.shadowMap.enabled = params.get('shadows') === '1';
  xrLighting.setActive(true);
  world.launch.warmUp();
  pacing.reset();
  frameMetrics.reset();
  wristRate.reset();
});
renderer.xr.addEventListener('sessionend', () => {
  renderer.shadowMap.enabled = params.get('shadows') !== '0';
  xrLighting.setActive(false);
  pacing.reset();
  frameMetrics.reset();
  wristRate.reset();
});
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04050c);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 4000);

const player = new THREE.Group();       // the rig locomotion moves
player.position.set(-0.7, 0, 0.2);      // spawn by the stand
player.add(camera);
camera.position.set(0, 1.65, 0);        // desktop eye height; XR overrides
scene.add(player);

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (attract.active) title.layout();
  if (stage.active) stage.layout();
  if (interactions.desktop?.enabled) interactions.desktop.resize();
});

// ---------------------------------------------------------------------------
// systems

const pool = new ParticlePool(96000, terrainHeight);
scene.add(pool.points);

const audio = new AudioEngine();
const fireworks = new FireworksSystem(scene, pool, audio, terrainHeight);
const world = createWorld(scene, fireworks, pool, audio);
const xrLighting = new XRLighting(scene, fireworks);
const interactions = new Interactions({ scene, camera, player, renderer, fireworks, world, audio });

// XR hands
interactions.hands.push(new XRHand(0, interactions), new XRHand(1, interactions));

// ---------------------------------------------------------------------------
// entry buttons

const overlay = document.getElementById('overlay');
const btnVR = document.getElementById('btn-vr');
const btnDesktop = document.getElementById('btn-desktop');

let xrSession = null;
let muted = false;
const utilities = document.querySelector('#utilities');
const soundBtn = document.querySelector('#sound-btn');
const fullBtn = document.querySelector('#full-btn');
const help = document.querySelector('#help');
const director = new Conductor(fireworks, world);
interactions.director = director;
const stage = setupStage(interactions, director, startDesktop, exit);
const attract = { active:false, enabled:!params.get('demo') && !params.get('autostart') };
let title;

function syncAudio() {
  if (audio.ctx) audio.setActive(!document.hidden && !attract.active, muted);
}
function startAudio() {
  audio.init().then(syncAudio).catch(err => console.warn('Audio unavailable', err));
  if (muted) syncAudio();
}
function setUtility(button, label, icon) {
  button.title = label;
  button.setAttribute('aria-label', label);
  button.querySelector('use').setAttribute('href', '#' + icon);
}
soundBtn.onclick = () => {
  muted = !muted;
  setUtility(soundBtn, muted ? 'Enable sound' : 'Mute sound', muted ? 'mute' : 'sound');
  syncAudio();
};
document.addEventListener('visibilitychange',syncAudio);
fullBtn.hidden = !document.fullscreenEnabled;
fullBtn.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { fullBtn.hidden = true; }
};
document.addEventListener('fullscreenchange', () => {
  const open = !!document.fullscreenElement;
  setUtility(fullBtn, open ? 'Exit fullscreen' : 'Fullscreen', open ? 'shrink' : 'full');
});
document.querySelector('#btn-help').onclick = () => help.showModal();
help.addEventListener('click',e=>{ if (e.target===help && !help.matches(':hover')) help.close(); });

function resetView() {
  camera.position.set(0,1.65,0);
  camera.rotation.set(0,0,0);
  camera.fov = 70;
  camera.updateProjectionMatrix();
  player.position.set(-0.7,0,0.2);
  player.rotation.set(0,0,0);
}
function attractStart() {
  if (!attract.enabled) return;
  for (const ball of world.starDrop.balls) world.starDrop.reset(ball);
  world.starDrop.skipReady = 0;
  for(const toy of world.flyers) toy.reset();
  world.visitors.enabled = false;
  world.visitors.reset();
  stage.leave();
  overlay.classList.remove('hidden');
  overlay.inert = false;
  utilities.hidden = false;
  attract.active = true;
  audio.setActive(false);
  world.launch.abort();
  world.launch.moveTo('camp');
  if (world.show.running) world.show.stop();
  if (world.detonator.anim === 'down') world.detonator.rearm();
  title ??= titleScene(interactions);
  title.enter();
}
function enter() {
  world.visitors.enabled = true;
  if (attract.active) {
    title.leave();
    attract.active = false;
  }
  if (!params.get('demo')) resetView();
  stage.leave();
  overlay.classList.add('hidden');
  overlay.inert = true;
  startAudio();
}

const headset = document.documentElement.classList.contains('headset');
async function checkVR() {
  let supported = false;
  try {
    supported = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr');
  } catch { /* Access may be blocked by the browser. */ }
  if (supported) {
    btnVR.hidden = false;
    btnDesktop.classList.remove('primary');
  } else if (headset && !document.querySelector('#actions').hidden) {
    // Keep the one entry point available for a retry after access changes.
    btnVR.hidden = false;
    document.querySelector('#error').textContent = window.isSecureContext
      ? 'VR isn’t available yet. Check headset access, then try Enter VR again.'
      : 'Open this game over HTTPS to enter VR.';
  }
}
checkVR();

btnVR.onclick = async () => {
  const status = document.querySelector('#error');
  btnVR.disabled = true;
  status.textContent = '';
  try {
    // Request the session before spending the user gesture on Web Audio.
    xrSession = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor'],
    });
    xrSession.addEventListener('end', () => {
      xrSession = null;
      interactions.floorOffset = floorCheck = 0;
      resetView();
      attractStart();
    }, { once:true });
    enter();
    utilities.hidden = true;
    interactions.floorOffset = 0;
    floorCheck = 2;
    await renderer.xr.setSession(xrSession);
  } catch (err) {
    status.textContent = 'VR could not start. Allow headset access and try again.';
    console.warn(err);
    if (xrSession) await xrSession.end();
  } finally { btnVR.disabled = false; }
};

function startDesktop() {
  enter();
  utilities.hidden = true;
  if (params.get('demo')) return;
  interactions.desktop ??= new DesktopControls(interactions);
  interactions.desktop.enable();
}
function play(show) {
  enter();
  stage.enter(show);
}
document.querySelector('#btn-sandbox').onclick = startDesktop;
btnDesktop.onclick = () => play(false);
document.querySelector('#btn-show').onclick = () => play(true);
function exit() {
  if (xrSession) { xrSession.end(); return; }
  if (interactions.desktop?.enabled) {
    if (interactions.desktop.held) interactions.desktop.toggleGrab();
    interactions.desktop.disable();
  }
  // Automated desktop launches skip the title only on first load.
  attract.enabled = true;
  attractStart();
}
interactions.onExit = exit;
document.addEventListener('keydown', e => {
  if (interactions.desktop?.enabled && e.code === 'KeyM') exit();
});

// plant + light a firework somewhere in the camera's forward field
function spawnFieldFirework(type, rMin, rMax, spread) {
  const item = fireworks.createItem(type);
  _demoFwd.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_demoQ));
  _demoFwd.y = 0;
  if (_demoFwd.lengthSq() < 0.01) _demoFwd.set(0, 0, -1);
  _demoFwd.normalize();
  const r = randRange(rMin, rMax);
  const s = randRange(-spread, spread);
  const x = player.position.x + _demoFwd.x * r - _demoFwd.z * s;
  const z = player.position.z + _demoFwd.z * r + _demoFwd.x * s;
  item.root.position.set(x, terrainHeight(x, z), z);
  item.root.rotateOnWorldAxis(
    new THREE.Vector3(randRange(-1, 1), 0, randRange(-1, 1)).normalize(),
    randRange(0, 0.3),
  );
  item.state = 'planted';
  item.ignite();
  return item;
}

// ---------------------------------------------------------------------------
// demo mode: the desert entertains itself

let demo = null;
if (params.get('demo')) {
  demo = { next: 1.2, orbit: params.get('orbit') !== '0' };
  // ?look=up pitches the spectator camera at the sky — bursts break 50-100 m
  // nearly overhead, so the default horizon view never catches them in
  // screenshots
  if (params.get('look') === 'up') camera.rotation.x = 1.05;
}

const _demoQ = new THREE.Quaternion();
const _demoFwd = new THREE.Vector3();

function demoUpdate(dt, time) {
  demo.next -= dt;
  if (demo.next <= 0) {
    demo.next = randRange(1.6, 3.2);
    const type = randPick(['rocketSmall', 'rocketMed', 'rocketMed', 'rocketLarge', 'rocketLarge', 'rocketGrand', 'cake', 'fountain', 'candle', 'pinwheel', 'pinwheel', 'belt', 'belt']);
    // spawn in front of wherever the camera actually faces
    spawnFieldFirework(type, 7, 18, 8);
  }
  if (demo.orbit) {
    player.rotation.y += dt * 0.02;
  }
}

// autostart hooks for automated testing
if (params.get('autostart') === 'desktop' || params.get('demo')) {
  setTimeout(() => startDesktop(), 50);
}

// expose for tests / tinkering
window.__app = { scene, camera, player, renderer, fireworks, world, audio, pool, interactions, director, stage, WIND, THREE };
const frameMetrics = new FrameMetrics();
const saved = (() => { try { return localStorage.getItem('fps'); } catch { return null; } })();
const wristRate = new WristRate(params.get('stats') === '1' || saved === '1');
const rateBtn = document.querySelector('#fps-btn');
const rateLabel = document.querySelector('#fps');
function setRate(on = !wristRate.enabled) {
  wristRate.toggle(on);
  try { localStorage.setItem('fps', on ? '1' : '0'); } catch { /* private browsing */ }
  rateBtn.setAttribute('aria-pressed', String(on));
  rateBtn.title = on ? 'Hide frame rate' : 'Show frame rate';
  rateBtn.setAttribute('aria-label', rateBtn.title);
  rateLabel.hidden = !on;
  rateLabel.textContent = '';
  return on;
}
setRate(wristRate.enabled);
rateBtn.onclick = () => setRate();
interactions.onRate = setRate;
window.__app.getPerformance = () => ({
  ...frameMetrics.snapshot(renderer.xr.getSession()?.frameRate),
  drawCalls: renderer.info.render.calls,
  particleSlotsSubmitted: pool.points.geometry.drawRange.count,
  particleCapacity: pool.capacity,
  xrScale,
  foveation: renderer.xr.getFoveation() ?? 0,
  triangles: renderer.info.render.triangles,
  shadows: renderer.shadowMap.enabled,
});

// the menu is up on load: let the desert perform behind it
attractStart();

// ---------------------------------------------------------------------------
// frame loop

const clock = new THREE.Clock();
const _headWorld = new THREE.Vector3();
let firstFrame = true;
let time = 0;
let floorCheck = 0;   // countdown to the one-shot head-height sanity sample

renderer.setAnimationLoop((timestamp) => {
  const submissionStart = performance.now();
  const dt = Math.min(clock.getDelta(), 0.05);
  time += dt;

  // keep the rig glued to the dunes under the head. Small steps are
  // rate-capped so dune-walking reads as gentle swell, not head bob; big
  // jumps (teleports) still snap at full lerp speed.
  camera.getWorldPosition(_headWorld);
  world.launch.ride(dt);
  // On the lift and in the ship, follow the floor vertically. Horizontal
  // room-scale motion belongs to the headset, even when leaning over a rail.
  if (!world.launch.movingFloor) {
    const edge = TERRAIN_SIZE / 2 - 1;
    player.position.x += clamp(_headWorld.x, -edge, edge) - _headWorld.x;
    player.position.z += clamp(_headWorld.z, -edge, edge) - _headWorld.z;
    clearArch(_headWorld.x, _headWorld.z, player);
  }
  const targetY = world.launch.floorAt(_headWorld.x, _headWorld.z) + interactions.floorOffset;
  let dy = (targetY - player.position.y) * Math.min(1, dt * 12);
  if (Math.abs(targetY - player.position.y) < 2) {
    dy = clamp(dy, -2.2 * dt, 2.2 * dt);
  }
  if (world.launch.movingFloor) dy = targetY - player.position.y; // ride the lift exactly
  player.position.y += dy;

  // floor-reference fallback: if the runtime refused 'local-floor', head
  // poses arrive near y=0 and the player's eyes end up in the sand. Sample
  // the local head height a moment into the session; if it's implausibly
  // low for a tracked human, lift the rig by a standing eye height.
  if (renderer.xr.isPresenting && floorCheck > 0) {
    floorCheck -= dt;
    if (floorCheck <= 0 && camera.position.y < 0.5) interactions.floorOffset = 1.6;
  }

  world.launch.eyeAt.copy(_headWorld);
  world.update(dt, time);
  fireworks.update(dt, time);
  interactions.update(dt, time);
  if (demo) demoUpdate(dt, time);
  if (attract.active) title.update(dt);
  director.update();
  stage.update(dt);

  // gl_PointSize is in framebuffer pixels — in XR that's the eye buffer,
  // not the mirror canvas
  let fbWidth = renderer.domElement.width;
  let fbHeight = renderer.domElement.height;
  if (renderer.xr.isPresenting) {
    const viewport = renderer.xr.getCamera().cameras[0]?.viewport;
    if (viewport) {
      fbWidth = viewport.z;
      fbHeight = viewport.w;
    }
    wristRate.update(timestamp, interactions.hands, renderer.xr.getSession()?.frameRate || 72);
  } else {
    const rate = wristRate.sample(timestamp, 60);
    if (rate) rateLabel.textContent = rate.rate + ' FPS';
  }
  pool.update(time, fbWidth, fbHeight);
  world.setViewport?.(fbWidth, fbHeight);
  audio.updateListener(renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);

  xrLighting.update(camera);
  pacing.record(timestamp);
  renderer.render(scene, camera);
  if (firstFrame) {
    document.body.classList.remove('loading');
    firstFrame = false;
  }
  frameMetrics.record(timestamp, performance.now() - submissionStart);
});
