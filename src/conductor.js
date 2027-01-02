import * as THREE from 'three';
import { SkyPen } from './skywriting.js';
import { VIEWS, LABELS, PAYLOADS, landingMark } from './flight-panel.js';
import { clamp } from './utils.js';
import { clearArch, traceArch } from './echo-shore.js';
import { terrainHeight } from './terrain.js';

// A cue can contain a second, delayed break. Keeping these recipes in the
// scene (not the UI) lets the two controllers and the desktop share them.
export const EFFECTS = [
  { name: 'Crown', echo: 'crown', pattern: 'chrys', a: 0xffb843, b: 0x26ffdd, size: 1.12, heart: 'strobe' },
  { name: 'Bloom', pattern: 'dahlia', a: 0xff1140, b: 0xff91b6, size: 1.02, heart: 'ring' },
  { name: 'Orbit', echo: 'orbit', pattern: 'saturn', a: 0xff2863, b: 0x28b5ff, size: 0.88, heart: 'peony' },
  { name: 'Willow', pattern: 'willow', a: 0xb06aff, b: 0xf8acff, size: 1.19, heart: 'leaves' },
  { name: 'Frost', pattern: 'corona', a: 0x358aff, b: 0x81e8ff, size: 0.95, heart: 'crackle' },
  { name: 'Cascade', pattern: 'kamuro', a: 0xffc255, b: 0xfff4d5, size: 1.24, heart: 'thousandbloom' },
];

export class Conductor {
  constructor(fireworks, world) {
    this.fw = fireworks;
    this.world = world;
    this.index = 0;
    this.shots = 0;
    this.lastLaunch = new Map();
    this.resetLoop();
  }

  // Record world-space launches, not head poses. The loop stays over
  // the same part of the lake when you turn or walk through the camp.
  resetLoop() {
    this.mode = 'idle';
    this.cues = [];
    this.cursor = 0;
  }

  toggleLoop() {
    if (this.world.show.running || this.world.detonator.anim === 'down') return;
    if (this.mode === 'idle') {
      this.mode = 'recording';
      this.start = this.fw.time;
    } else if (this.mode === 'recording' && this.cues.length) {
      this.mode = 'playing';
      this.duration = Math.max(2, this.fw.time - this.start + 0.35);
      // Leave room after the last launch for its report.
      this.start = this.fw.time + 0.35;
    } else this.resetLoop();
  }

  update() {
    if (this.mode === 'idle') return;
    if (this.world.show.running) return this.resetLoop();
    if (this.mode === 'recording') {
      if (this.fw.time - this.start >= 20) this.toggleLoop();
      return;
    }
    const t = this.fw.time - this.start;
    while (this.cursor < this.cues.length && this.cues[this.cursor].time <= t) {
      this.fire(this.cues[this.cursor++]);
    }
    if (t >= this.duration) {
      this.start += this.duration;
      this.cursor = 0;
    }
  }

  toggleShow() {
    this.resetLoop();
    const { show, detonator, launch } = this.world;
    if (launch?.busy) return;
    if (show.running) show.stop();
    else if (detonator.anim === 'down') detonator.rearm();
    else detonator.autoPlunge();
  }

  // Intersect the aim ray with a dome. Invert the display comet's exact
  // drag-integrated trajectory so that it opens under the pointer, even
  // when looking up in VR. Keep low taps clear of the far bank.
  launch(origin, ray, source, repeat = false, drawing = null) {
    if (this.world.launch?.onboard) return this.world.launch.firePayload();
    const fw = this.fw;
    const elapsed = fw.time - (this.lastLaunch.get(source) ?? -Infinity);
    // People lift the pen briefly between strokes. Give quick successive
    // strokes the smaller burst and keep both hands on separate timers.
    const cooldown = this.world.show.running ? 0.65 : 0.34;
    if (elapsed < (drawing ? 0.14 : cooldown)) return false;
    const effect = drawing?.effect ?? EFFECTS[this.index];
    // Pick a visible rock face before lifting low sky taps above the bank.
    // Give a direct hit enough fuse to ricochet back into view.
    const target = !drawing && traceArch(origin, origin.clone().addScaledVector(ray.clone().normalize(), 94));
    let goal;
    if (target) goal = target.point;
    else if (drawing) goal = drawing.center.clone();
    else {
      const dir = ray.clone().normalize();
      if (dir.y < 0.19) {
        dir.y = 0;
        dir.normalize().multiplyScalar(0.98);
        dir.y = 0.2;
      }
      goal = origin.clone().addScaledVector(dir, 94);
    }
    const pad = origin.clone().lerp(goal, target ? 0.34 : 0.7);
    pad.y = terrainHeight(pad.x, pad.z) + 0.22;
    // The usual remote mortar can otherwise be placed inside a pillar, or
    // even on its far side when the player is standing under the span.
    if (!clearArch(pad.x, pad.z) || traceArch(origin, pad)) pad.copy(origin);
    if (!target) goal.y = Math.max(pad.y + (drawing ? 5 : 15), goal.y);
    // A sustained sweep interleaves smaller, shorter-lived shells. Bound
    // both player hands independently and leave room for the main show.
    // Rapid taps need the same protection as held triggers while a
    // Crown or Orbit still has its delayed second break pending.
    const small = repeat || elapsed < cooldown || this.world.show.running || this.mode === 'playing' ||
      (!drawing && !!effect.echo && elapsed < 1.15);
    this.lastLaunch.set(source, fw.time);
    this.shots++;
    // The hotter lift spends its energy early, then coasts briefly in the dark.
    // Freeze the viewpoint for recorded rings, even if the player walks away.
    const echo = !drawing && effect.echo
      ? { goal, eye: origin.clone(), orbit: effect.echo === 'orbit', compact: small } : null;
    const drag = echo ? (echo.orbit ? 1.63 : 1.88) : 0.35;
    const gravity = echo ? 1 : 0.9;
    const flightT = echo ? (echo.orbit ? 1.04 : 1.36) : 0.88 + clamp((goal.y - pad.y) / 120, 0, 0.65);
    if (!target && !drawing) this.world.visitors?.aim(origin,ray,effect.a,flightT);
    const aimTime = target ? flightT * 0.42 : flightT;
    const k = -Math.expm1(-drag * aimTime) / drag;
    const velocity = goal.clone().sub(pad);
    velocity.y += (9.81 * gravity * (aimTime - k)) / drag;
    velocity.divideScalar(k);
    const cue = { pad, velocity, effect, flightT, small, drawing, echo, drag, gravity };
    if (this.mode === 'recording') {
      cue.time = fw.time - this.start;
      this.cues.push(cue);
    }
    this.fire(cue);
    return true;
  }

  fire({ pad, velocity, effect, flightT, small, drawing, echo, drag, gravity }) {
    const fw = this.fw;
    const size = effect.size * (small ? 0.58 : 1);
    fw.mortarShot(pad, {
      echo, drag, gravity,
      dir: velocity,
      speed: velocity.length(),
      flightT,
      size,
      palette: effect,
      pattern: drawing ? 'skywriting' : effect.pattern,
      drawing: drawing ? { ...drawing, small } : undefined,
      tail: small ? undefined : 'glitter',
      sound: small ? 'med' : 'big',
      driftScale: 0.048,
      onBurst:
        small || drawing || echo
          ? undefined
          : (pos) => {
              fw.schedule(0.58, () =>
                fw.burst(pos, {
                  pattern: effect.heart,
                  palette: { a: effect.b, b: 0xfff2cf },
                  size: 0.38,
                  sound: 'small',
                  noFlash: true,
                })
              );
            },
    });
  }
}

// Tiny diagrams of the six effects, drawn in the colors of the real stars.
function icon(effect, i) {
  let paths = '';
  const n = [22, 15, 23, 16, 12, 18][i];
  for (let j = 0; j < n; j++) {
    const angle = (j * 2 * Math.PI) / n;
    const r = j % 2 ? 17 : 13;
    const x = Math.cos(angle) * r,
      y = Math.sin(angle) * r;
    const d =
      i === 2
        ? 'M' + x + ' ' + y * 0.48 + 'v1'
        : i === 3 || i === 5
          ? 'M0 0 Q' + x + ' ' + (y - 13) + ' ' + x + ' ' + (6 + y * 0.7)
          : 'M' + x * 0.19 + ' ' + y * 0.19 + ' L' + x * 0.77 + ' ' + y * 0.77 + ' M' + x + ' ' + y + 'v0.6';
    paths +=
      '<path stroke="#' + (j % 3 ? effect.a : effect.b).toString(16).padStart(6, '0') + '" d="' + d + '"/>';
  }
  return (
    '<svg aria-hidden="true" viewBox="-21 -21 42 42">' +
    paths +
    '<circle r="' +
    (i === 2 ? 6 : 1.5) +
    '" stroke="white"/></svg>'
  );
}

// Steering from a flat screen: drag anywhere, or use the arrow keys. The craft
// leans the way you push, as seen from camp.
function setupFlying(ix) {
  const { launch } = ix.world, canvas = ix.renderer.domElement;
  const keys = new Set();
  let grip = null;
  const flying = () => launch.pilot === 'screen';
  const apply = () => {
    if (!flying() || grip) return;
    launch.steerFrom(Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft')),
      Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp')), ix.player.rotation.y);
  };
  // Capture, so a drag that steers never also launches a firework.
  canvas.addEventListener('pointerdown', (e) => {
    if (!flying()) return;
    grip = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    e.stopImmediatePropagation();
  }, true);
  canvas.addEventListener('pointermove', (e) => {
    if (grip?.id !== e.pointerId) return;
    e.stopImmediatePropagation();
    if (!flying()) return;
    launch.steerFrom(clamp((e.clientX - grip.x) / 90, -1, 1), clamp((e.clientY - grip.y) / 90, -1, 1), ix.player.rotation.y);
  }, true);
  for (const name of ['pointerup', 'pointercancel']) canvas.addEventListener(name, (e) => {
    if (grip?.id !== e.pointerId) return;
    grip = null;
    e.stopImmediatePropagation();
    apply();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!e.code.startsWith('Arrow')) return;
    // Reaching for the arrows is asking for control.
    if (launch.canFly && !launch.pilot && !ix.renderer.xr.isPresenting) launch.takeStick('screen');
    keys.add(e.code);
    if (flying()) e.preventDefault();
    apply();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    apply();
  });
  window.addEventListener('blur', () => {
    keys.clear();
    grip = null;
    apply();
  });
}

export function setupStage(ix, director, enterCamp, exit) {
  const { camera, renderer, world } = ix;
  const ui = document.querySelector('#play-ui');
  const choices = document.querySelector('#choices');
  const toggle = document.querySelector('#show-toggle');
  const loop = document.querySelector('#loop');
  const hint = document.querySelector('#hint');
  const draw = document.querySelector('#draw');
  const pen = new SkyPen(ix.fireworks);
  let writing = false;
  const canvas = renderer.domElement;
  const ray = new THREE.Raycaster();
  let active = false,
    pointer = null,
    messageUntil = 0,
    lastShowing = false,
    lastFlying = false,
    lastSpot = null;
  const look = new THREE.Vector3(), from = new THREE.Vector3();
  let idleAt = 0;
  const wake = () => {
    if (!active) return;
    idleAt = ix.fireworks.time + 4;
    document.body.classList.remove('watching');
  };
  window.addEventListener('pointermove', wake);
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);
  const buttons = EFFECTS.map((effect, i) => {
    const button = document.createElement('button');
    button.innerHTML = icon(effect, i) + effect.name;
    button.onclick = (e) => {
      select(i);
      // A pointer selection should leave Space available for a center shot.
      if (e.detail) button.blur();
    };
    choices.append(button);
    return button;
  });
  function select(i) {
    director.index = i;
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
  }
  function message(text) {
    hint.textContent = text;
    hint.style.opacity = '1';
    messageUntil = ix.fireworks.time + 4;
  }
  function setWriting(enabled) {
    pen.cancel();
    pointer = null;
    writing = enabled;
    draw.setAttribute('aria-pressed', String(enabled));
    message(
      enabled ? 'Draw in the sky · Release to launch' : 'Tap the sky to launch · Hold to fire a volley'
    );
  }
  draw.onclick = (e) => {
    setWriting(!writing);
    if (e.detail) draw.blur();
  };
  function aim(x, y) {
    ray.setFromCamera({ x: x * 2 - 1, y: 1 - y * 2 }, camera);
    return ray.ray;
  }
  function shoot(x, y, repeat) {
    aim(x, y);
    if (director.launch(ray.ray.origin, ray.ray.direction, 'screen', repeat)) hint.style.opacity = '0';
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!active || pointer || e.button !== 0) return;
    if (atPad && launch.console.root.visible) {
      aim(e.clientX / innerWidth, e.clientY / innerHeight);
      const hit = launch.console.pick(ray);
      if (hit?.travel) return goTo(hit.travel);
      if (hit?.payload) return launch.console.select(hit.payload);
      if (hit?.handle) return hit.handle.autoPlunge();
    }
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX / innerWidth, y: e.clientY / innerHeight };
    if (writing) {
      const { origin, direction } = aim(pointer.x, pointer.y);
      if (!pen.begin(origin, direction, EFFECTS[director.index])) {
        message('Start your drawing above the horizon');
        pointer = null;
      } else hint.style.opacity = '0';
    } else shoot(pointer.x, pointer.y, false);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointer?.id !== e.pointerId) return;
    pointer.x = e.clientX / innerWidth;
    pointer.y = e.clientY / innerHeight;
    if (writing) pen.draw(aim(pointer.x, pointer.y).direction);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(event, (e) => {
      if (e.pointerId !== pointer?.id) return;
      if (writing && event === 'pointerup') {
        pen.draw(aim(e.clientX / innerWidth, e.clientY / innerHeight).direction);
        if (!pen.finish(director)) message('Drag across the sky to draw');
      } else pen.cancel();
      pointer = null;
    });
  }
  window.addEventListener('blur', () => {
    pen.cancel();
    pointer = null;
  });
  window.addEventListener('keydown', (e) => {
    if (!active || e.repeat) return;
    if (e.key === 'Escape') {
      if (writing) setWriting(false);
      else exit();
    }
    if (e.code === 'KeyD') setWriting(!writing);
    if (e.code === 'KeyL') director.toggleLoop();
    if (/^[1-6]$/.test(e.key)) select(Number(e.key) - 1);
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      shoot(0.5, 0.46, false);
    }
  });
  document.querySelector('#camp').onclick = enterCamp;
  document.querySelector('#back-btn').onclick = exit;
  toggle.onclick = () => director.toggleShow();
  const { launch } = world;
  const rocket = document.querySelector('#launch-rocket');
  const stick = document.querySelector('#fly');
  const scope = document.querySelector('#landing-scope');
  const blip = document.querySelector('#blip');
  const miss = document.querySelector('#miss');
  const view = document.querySelector('#view');
  const leavePad = document.querySelector('#leave-pad');
  // On a screen the first tap turns to the pad. Pick a view, then launch.
  let atPad = false;
  rocket.onclick = () => {
    if (!atPad) {
      if (world.show.running) return;
      setWriting(false);
      director.resetLoop();
      atPad = true;
      goTo('camp');
    } else if (launch.canAbort) launch.console.pushAbort();
    else if (launch.start()) launch.console.throwLever();
  };
  const payloads = document.querySelector('#payloads');
  function key(group, label, action) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = action;
    group.append(b);
    return b;
  }
  const views = [...VIEWS, 'foot'];
  const viewKeys = views.map(id => key(view, LABELS[id], () => goTo(id)));
  const lenses = PAYLOADS.map(name => key(payloads, name, () => launch.console.select(name)));
  let atDesk = false;
  const deskVisible = () => atPad && launch.spot.id === 'camp' && !launch.busy;
  function highlight(keys, index) {
    for (let i = 0; i < keys.length; i++) {
      const pressed = String(i === index);
      if (keys[i].getAttribute('aria-pressed') !== pressed) keys[i].setAttribute('aria-pressed', pressed);
    }
  }
  leavePad.onclick = () => {
    launch.abort();
    atPad = false;
    launch.moveTo('camp');
  };
  function goTo(id) {
    launch.moveTo(id);
    lastSpot = null;
  }
  stick.onclick = () => launch.takeStick(launch.pilot ? null : 'screen');
  setupFlying(ix);
  loop.onclick = () => director.toggleLoop();
  function layout() {
    const narrow = camera.aspect < 0.88;
    const showing = world.show.running || world.detonator.anim === 'down';
    ui.classList.toggle('at-desk', deskVisible());
    if (atPad) {
      const { spot } = launch;
      atDesk = deskVisible();
      const tower = spot.id === 'deck';
      camera.fov = narrow ? 92 : atDesk ? 98 : launch.onboard ? 73 : tower ? 88 : 78;
      camera.updateProjectionMatrix();
      if (atDesk) {
        // A second sightline from the lakeside for the screen-only director.
        const range = Math.max(.73, .85 / camera.aspect);
        const desk = launch.console.root;
        desk.position.set(-42, .095, -28);
        desk.rotation.y = Math.atan2(-191, -19) + .09;
        desk.updateMatrixWorld(true);
        ix.player.position.set(0, 0, range).applyAxisAngle(camera.up, desk.rotation.y).add(desk.position);
        ix.player.position.y = terrainHeight(ix.player.position.x, ix.player.position.z);
        ix.player.rotation.set(0, desk.rotation.y, 0);
      } else {
        if (spot.id === 'camp') ix.player.position.set(8, 0, -8.6);
        else ix.player.position.copy(spot.stand);
        ix.player.rotation.set(0, spot.yaw, 0);
      }
      camera.rotation.set(atDesk ? (narrow ? 0 : -.136) : launch.onboard ? -.045 : .5, 0, 0);
      ix.player.updateMatrixWorld();
      return;
    }
    camera.fov = narrow ? 96 : showing ? 82 : 70;
    camera.rotation.set(narrow ? 0.46 : showing ? 0.49 : 0.37, 0, 0);
    camera.updateProjectionMatrix();
    ix.player.position.set(narrow ? 6 : 4, 0, narrow ? 3 : -2.8);
    // Frame the show between the arch and the tower on widescreen.
    // On phones, spend the narrower horizontal field on the shells.
    const center = world.show.pads[camera.aspect >= 1.6 ? 1 : camera.aspect >= 1.25 ? 3 : 4];
    const eye = ix.player.position;
    ix.player.rotation.set(0, showing ? Math.atan2(eye.x - center.x, eye.z - center.z) : -0.025, 0);
    ix.player.updateMatrixWorld();
  }
  return {
    layout,
    get active() {
      return active;
    },
    enter(show) {
      ui.hidden = false;
      active = true;
      wake();
      select(director.index);
      if (show && !world.show.running) director.toggleShow();
      layout();
      canvas.style.cursor = 'crosshair';
      message(show ? 'Tap the sky to join in' : 'Tap the sky to launch · Hold to fire a volley');
    },
    leave() {
      pen.cancel();
      writing = false;
      draw.setAttribute('aria-pressed', 'false');
      pointer = null;
      director.resetLoop();
      document.body.classList.remove('watching');
      atDesk = atPad = lastFlying = false;
      ui.classList.remove('launching', 'at-desk');
      launch.console.place(launch.spot);
      launch.console.root.visible = true;
      ui.hidden = true;
      active = false;
      canvas.style.cursor = '';
    },
    update(dt = 0.016) {
      if (!active) return;
      ix.destination = null; // this mode places its own camera
      const flying = atPad;
      if (atDesk !== deskVisible() || flying !== lastFlying || (atPad && launch.spot !== lastSpot)) {
        lastFlying = flying;
        lastSpot = launch.spot;
        layout();
      }
      if (flying && !atDesk && !launch.onboard) {
        // Follow the rocket. Only ever on a flat screen, never in a headset.
        launch.focus(look);
        if (launch.spot.id === 'deck' && launch.liftY > 70) {
          // Keep the sightline above the platform and between the railings.
          if (launch.state === 'flight') look.y = launch.flight.y + 94;
          else if (launch.state === 'ready' || launch.state === 'count') look.y = 117;
          else look.y = Math.max(look.y, launch.liftY - 7);
        }
        const d = look.sub(camera.getWorldPosition(from));
        const k = 1 - Math.exp(-dt * 2.4);
        const turn = Math.atan2(-d.x, -d.z) - ix.player.rotation.y;
        ix.player.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
        const lift = Math.max(-1.35, Math.atan2(d.y, Math.hypot(d.x, d.z)));
        camera.rotation.x += (Math.min(1.35, lift) - camera.rotation.x) * k;
      }
      const showLabel = !atPad ? 'Rocket' : launch.canAbort ? (launch.guardUp ? (launch.state === 'count' ? 'Confirm abort' : 'Blow it up') : 'Abort') : launch.canSkip ? 'Next rocket' : 'Launch';
      if (rocket.textContent !== showLabel) rocket.textContent = showLabel;
      rocket.hidden = world.show.running || (atPad && !['ready', 'count'].includes(launch.state) && !launch.canSkip && !launch.canAbort);
      view.hidden = leavePad.hidden = !atPad;
      launch.console.root.visible = !atPad || atDesk;
      payloads.hidden = !atPad || launch.busy;
      if (atPad) {
        highlight(viewKeys, views.indexOf(launch.spot.id));
        if (!launch.busy) highlight(lenses, launch.payload);
      }
      toggle.hidden = flying;
      ui.classList.toggle('launching', flying);
      stick.hidden = !launch.canFly;
      scope.hidden = !atPad || !launch.canFly;
      if (!scope.hidden) {
        const mark = landingMark(launch.back, ix.player.rotation.y - launch.root.rotation.y);
        blip.style.left = 50 + 45 * mark.x + '%';
        blip.style.top = 50 + 45 * mark.y + '%';
        blip.style.color = mark.distance < 3.6 ? '#6cfff1' : '#ffb336';
        miss.value = mark.distance.toFixed(1) + ' m';
      }
      const pilotLabel = launch.pilot ? 'Autopilot' : 'Fly it home';
      if (stick.textContent !== pilotLabel) stick.textContent = pilotLabel;
      if (flying) {
        const [big, words] = launch.console.text();
        const small = words.replace('Push the red lever to launch', launch.onboard ? 'Tap the window to fire' : 'Load a payload and launch').replace('Pick Bunker below', 'Change your view').replace('Lever: next', 'Ready for the next').replace('Grab the stick to fly it', 'Autopilot has it');
        const guide = launch.onboard && launch.state === 'coast' && launch.payloadFired === 2
          ? 'Choose Tower to see the catch' : small;
        hint.textContent = launch.pilot ? big + ' · Steer the dot to the center' : big + ' · ' + guide;
        hint.style.opacity = '1';
        messageUntil = ix.fireworks.time + 1;
      }
      if (pointer && !writing) shoot(pointer.x, pointer.y, true);
      if (ix.fireworks.time > messageUntil) hint.style.opacity = '0';
      const showing = world.show.running || world.detonator.anim === 'down';
      const recording = director.mode === 'recording';
      const label = recording
        ? 'Play loop · ' + Math.ceil(20 - (ix.fireworks.time - director.start)) + 's'
        : director.mode === 'playing'
          ? 'Stop loop'
          : 'Record loop';
      if (loop.textContent !== label) loop.textContent = label;
      if (loop.hidden !== showing) loop.hidden = showing;
      const hide = showing && ix.fireworks.time > idleAt && !pointer;
      document.body.classList.toggle('watching', hide);
      if (showing !== lastShowing) {
        layout();
        toggle.textContent = showing ? 'Stop show' : 'Watch show';
        lastShowing = showing;
      }
    },
  };
}
