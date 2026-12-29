import * as THREE from 'three';

// Limit the expensive per-fragment material lights during stereo rendering.
// All eight bursts still light smoke, water and sky independently through the
// particle uniforms. The lamp, fire and torch keep their own permanent lights.
export class XRLighting {
  constructor(scene, fireworks) {
    this.sources = [
      ...fireworks.flashes.lights,
      ...fireworks.utilFlashes.lights,
      ...fireworks.fuseLights.slots,
      ...fireworks.emitterLights,
      { light: fireworks.rocketLight },
    ].map((s) => s.light);
    this.slots = Array.from({ length: 3 }, () => {
      const lamp = new THREE.PointLight(0xffffff, 0);
      lamp.visible = false;
      scene.add(lamp);
      return lamp;
    });
    this.selected = this.slots.map(() => null);
    this.previous = this.slots.map(() => null);
    this.scores = new Float32Array(this.slots.length);
    this.eye = new THREE.Vector3();
    this.active = false;
  }

  setActive(active) {
    this.active = active;
    for (const source of this.sources) source.visible = !active;
    for (const lamp of this.slots) {
      lamp.visible = active;
      lamp.intensity = 0;
    }
    this.selected.fill(null);
  }

  update(camera) {
    if (!this.active) return;
    camera.getWorldPosition(this.eye);
    const scores = this.scores;
    scores.fill(0);
    for (let i = 0; i < this.selected.length; i++) this.previous[i] = this.selected[i];
    for (const source of this.sources) {
      if (!source.intensity) continue;
      // Approximate irradiance at the player. Boost small local lights
      // to retain nearby fuse glow while distant shells break overhead.
      const d2 = this.eye.distanceToSquared(source.position);
      let score = source.intensity / Math.pow(Math.max(0.25, d2), source.decay * 0.5);
      if (d2 < 9) score *= 3;
      if (this.previous.includes(source)) score *= 1.18;
      let weakest = 0;
      for (let i = 1; i < scores.length; i++) if (scores[i] < scores[weakest]) weakest = i;
      if (score <= scores[weakest]) continue;
      scores[weakest] = score;
      this.selected[weakest] = source;
    }
    for (let i = 0; i < this.slots.length; i++) {
      const lamp = this.slots[i];
      const source = this.selected[i];
      if (!scores[i]) {
        this.selected[i] = null;
        lamp.intensity = 0;
        continue;
      }
      lamp.color.copy(source.color);
      lamp.position.copy(source.position);
      lamp.intensity = source.intensity;
      lamp.distance = source.distance;
      lamp.decay = source.decay;
    }
  }
}

// React to missed presentation intervals, not CPU submission time. Keep
// center detail and avoid oscillation with separate attack/recovery windows.
export class XRFramePacing {
  constructor(xr, override) {
    this.xr = xr;
    this.override = override;
    this.reset();
  }
  reset() {
    this.start = this.last = null;
    this.samples = this.late = this.stable = 0;
    this.level = 0;
    this.xr.setFoveation(this.override ?? 0);
  }
  record(timestamp) {
    if (this.override !== null || !this.xr.isPresenting) return;
    const elapsed = timestamp - this.last;
    this.last = timestamp;
    if (this.start === null || elapsed > 250) {
      this.start = timestamp;
      this.samples = this.late = this.stable = 0;
      return;
    }
    const hz = this.xr.getSession()?.frameRate || 72;
    this.samples++;
    if (elapsed > 1500 / hz) this.late++;
    if (timestamp - this.start < 1500 || this.samples < 20) return;
    const fraction = this.late / this.samples;
    this.stable = fraction < 0.02 ? this.stable + 1 : 0;
    const next =
      fraction > 0.09
        ? Math.min(2, this.level + 1)
        : this.stable >= 5
          ? Math.max(0, this.level - 1)
          : this.level;
    if (next !== this.level) {
      this.level = next;
      this.stable = 0;
      this.xr.setFoveation(next * 0.2);
    }
    this.start = timestamp;
    this.samples = this.late = 0;
  }
}

// The frame rate counter, off until asked for. Missed frames matter more than
// the average: the headset repeats an old picture for each one, which shows up
// as moving things stuttering. Count animation callbacks on the runtime clock.
// A small label on the left wrist refreshes once a second, including late
// frames, without a GPU readback or screen-space overlay.
export class WristRate {
  constructor(enabled = false) {
    this.enabled = enabled;
    this.reset();
  }

  toggle(on = !this.enabled) {
    this.enabled = on;
    this.reset();
    return on;
  }

  reset() {
    this.start = this.last = null;
    this.count = this.missed = 0;
    this.rate = null;
    if (this.badge) this.badge.visible = false;
  }

  // Returns { rate, missed } once a second.
  sample(timestamp, hz) {
    if (!this.enabled) return null;
    if (this.start === null) {
      this.start = this.last = timestamp;
      return null;
    }
    this.count++;
    this.missed += Math.max(0, Math.round(((timestamp - this.last) * hz) / 1000) - 1);
    this.last = timestamp;
    const span = timestamp - this.start;
    if (span < 1000) return null;
    const result = { rate: Math.round((this.count * 1000) / span), missed: this.missed };
    this.count = this.missed = 0;
    this.start = timestamp;
    return result;
  }

  update(timestamp, hands, hz = 72) {
    const result = this.sample(timestamp, hz);
    if (!result) return;
    const { rate, missed } = result;
    const left = hands.find((h) => h.handedness === 'left' && h.gamepad);
    if (!left) return;
    if (!this.badge) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 112;
      this.ctx = canvas.getContext('2d');
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      this.badge = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false }));
      this.badge.name = 'App FPS';
      this.badge.scale.set(0.112, 0.049, 1);
      this.badge.position.set(-0.093, 0.006, 0.012);
    }
    if (this.badge.parent !== left.grip) left.grip.add(this.badge);
    this.badge.visible = true;
    const key = rate + '/' + missed;
    if (this.rate === key) return;
    this.rate = key;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 256, 112);
    ctx.fillStyle = '#061323ee';
    ctx.beginPath();
    ctx.roundRect(0, 0, 256, 112, 20);
    ctx.fill();
    ctx.fillStyle = missed <= hz * 0.05 ? '#90ffe3' : '#ffd584';
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(rate + ' FPS', 128, 53);
    ctx.font = '30px sans-serif';
    ctx.fillText(missed + ' missed', 128, 93);
    this.badge.material.map.needsUpdate = true;
  }
}
