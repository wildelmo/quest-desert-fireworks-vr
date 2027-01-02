// A 150-second lake show. Color and shape are scored per pad, so a
// synchronized front can have a different voice on its wings and center.
// The running spark, three heights, quiet interlude and hard stop give the
// audience a few seconds to reset before the closing barrage.
//
// Build discipline: every launched effect registers a cue first, so the
// builder can count launch events per second and run the deterministic
// sound-budget demotion (big→med→small→null on overflow, anchors and
// salute chains untouched) before the event list is frozen. All "volume"
// comes from firing more and bigger reports through the LOCKED samples.

import * as THREE from 'three';
import { randRange, randPick, clamp } from './utils.js';
import { PALETTES } from './fireworks.js';

// Pairs are chosen in display space. Keep the second color saturated:
// a white accent in every overlapping shell turns the middle grey.
const REEF = { name: 'reef', a: 0x04efc3, b: 0x0785ff };
const IRIS = { name: 'iris', a: 0x8243ff, b: 0xff30c6 };
const ROSE = { name: 'rose', a: 0xff154f, b: 0xff6e35 };
const SKY = { name: 'sapphire', a: 0x2162ff, b: 0x43dcff };
const JADE = { name: 'jade', a: 0x34ec59, b: 0x00edc5 };
const PINK = { name: 'hibiscus', a: 0xff268f, b: 0xa135ff };
const GOLD = { name: 'pure gold', a: 0xffc04d, b: 0xfff2bb };
const PAL = (name) => PALETTES.find((p) => p.name === name) ?? randPick(PALETTES);
// Resolve each voice before budgeting, including its real report cost.
// Short scores repeat across a longer line of pads.
const part = (value, index) => Array.isArray(value) ? value[index % value.length] : value;
const _sparkPos = new THREE.Vector3();
const _padFlash = new THREE.Vector3();

// Three altitude bands, tuned so breaks land ~25-45 m (low — still above
// the dune line from camp, even off the near row), ~60-90 m (mid) and
// ~110-150 m (high). Layered simultaneous fire = the HK barge look.
// Break heights tuned against captures from the campsite (88 m out, mesas
// at ~12 deg): mid must clear ~65 m and high ~100 m or the whole body of
// the show huddles in a sliver above the mesa line and reads polite again.
const LAYERS = {
  low: { speed: [24, 32], flightT: [1.25, 1.65] },
  mid: { speed: [46, 54], flightT: [2.4, 2.8] },
  high: { speed: [64, 74], flightT: [3.4, 4.0] },
};

// pad groupings for the rhythm devices
const ALL9 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const EVENS = [0, 2, 4, 6, 8];
const ODDS = [1, 3, 5, 7];
const L2R = ALL9;
const R2L = [8, 7, 6, 5, 4, 3, 2, 1, 0];
const OUTSIDE_IN = [0, 8, 1, 7, 2, 6, 3, 5, 4];
const LOW = [9, 10, 11, 12, 13];

// one-shot VOICES allowed per second, sustained (lifts + reports + the
// crackle/sizzle tails boom() tows behind crackle patterns and big
// reports); brief peaks above this are reserved for the salute chains
// and the wall
const SOUND_CAP = 15;
const SOUND_RANK = { big: 3, med: 2, small: 1 };

export class FinaleShow {
  constructor(fireworks, audio, terrainHeight) {
    this.fw = fireworks;
    this.audio = audio;
    this.running = false;
    this.time = 0;
    this.events = [];
    this._ei = 0;
    this.duration = 0;
    this.sparkRun = null;   // the zap racing down the wire
    this.curtains = [];     // live waterfall sizzle loops
    this.onEnd = null;
    this._cues = [];        // launch cues (built, budgeted, then frozen)
    this.cues = [];         // frozen copy the QA harness reads
    this.soundBudget = null;

    // Both rows face camp across the open eastern half of the lake. Leave
    // the western end clear for the falling waterfall stars as well as lifts.
    this.pads = [];
    for (let i = 0; i < 9; i++) {
      const x = 5 + i * 7.5 + randRange(-1.2, 1.2);
      const z = -80 + i * 2.3 + randRange(-1.5, 1.5);
      this.pads.push(new THREE.Vector3(x, terrainHeight(x, z), z));
    }
    // Pontoons 9–13 carry the mines and crossing fans.
    for (let i = 0; i < 5; i++) {
      const x = 9 + i * 8.5 + randRange(-.85, .85);
      const z = -55 + i * 3.5 + randRange(-1, 1);
      this.pads.push(new THREE.Vector3(x, terrainHeight(x, z), z));
    }
  }

  // ---- firing primitives -------------------------------------------------

  /** Fire one shell from pad index `p` through the engine's mortar (plays
   *  its own lift). Used for feature shells that want engine-side extras
   *  like the tremalon glitter tail; unknown opts pass through harmlessly. */
  _shell(p, pattern, size, opts = {}) {
    const pad = this.pads[clamp(p, 0, this.pads.length - 1)];
    this.fw.mortarShot(pad, {
      pattern, size,
      palette: opts.palette ?? randPick(PALETTES),
      sound: opts.sound, // may be null after demotion — respected downstream
      speed: opts.speed ?? (43 + size * 12) * randRange(0.95, 1.05),
      flightT: opts.flightT ?? randRange(2.4, 2.8) + size * 0.4,
      spread: opts.spread ?? 0.10,
      dir: opts.dir, tail: opts.tail, burst: opts.burst,
    });
  }

  /**
   * Manual mortar: same ballistics as the engine's mortarShot, but the show
   * keeps control of the lift audio (a volley of nine can't afford nine
   * thoomps — the sound budget allows two per cue) and of the full burst
   * spec (pistil hearts, silent fizzle comets for the fans). Reuses the
   * locked 'lift' sample at position/gain/rate — never edits it.
   */
  _mortar(pad, pattern, size, o = {}) {
    const fw = this.fw;
    if (typeof fw._fireShot !== 'function') { // engine refactor safety net
      fw.mortarShot(pad, { pattern, size, ...o });
      return;
    }
    const spread = o.spread ?? 0.09;
    const dir = o.dir
      ? _padFlash.copy(o.dir).normalize()
      : _padFlash.set(randRange(-1, 1) * spread, 1, randRange(-1, 1) * spread).normalize();
    if (o.lift) {
      this.audio.play('lift', pad, {
        gain: 1.2, refDistance: 4, send: 0.45, rate: randRange(0.88, 1.08), delayBySound: true,
      });
      fw.flashes.flash(_sparkPos.copy(pad).setY(pad.y + 0.4), 0xffc890, 55, 0.16);
    }
    const palette = o.palette ?? randPick(PALETTES);
    const flightT = o.flightT ?? 2.4;
    const vel = new THREE.Vector3().copy(dir).multiplyScalar(o.speed ?? 46);
    fw._fireShot(pad.clone(), vel, new THREE.Color(palette.a), o.comet ?? (size >= 0.9 ? 1.4 : 1.0), {
      gravity: 0.9, drag: 0.35, flightT,
      onBurst: (p, v) => {
        if (o.burst === false) {
          // fan comet: dies the same quiet death as an engine-fired fan —
          // one fizzle implementation, not a drifting copy
          fw._fizzle(p, palette);
          return;
        }
        fw.burst(p, {
          pattern, size, palette, sound: o.sound ?? null,
          pistil: o.pistil, palette2: { a: palette.b }, drift: v?.clone().multiplyScalar(0.5),
        });
      },
    });
  }

  /** Execute one frozen cue (sound class may have been demoted at build). */
  _fire(c) {
    const pad = this.pads[clamp(c.pad, 0, this.pads.length - 1)];
    const o = c.o;
    if (c.kind === 'mine') {
      if (typeof this.fw.mine === 'function') {
        this.fw.mine(pad, {
          size: c.size, palette: o.palette, kind: o.mineKind ?? 'color', sound: !!c.lift,
        });
      } else {
        // the engine's mine() hasn't landed yet: a low snap-peony from the
        // same pad stands in for the column until the real eruption arrives
        this._mortar(pad, 'peony', 0.3, {
          palette: o.palette, sound: c.sound, lift: c.lift, speed: 26, flightT: 1.05, spread: 0.05,
        });
      }
      return;
    }
    if (o.engine) {
      this._shell(c.pad, c.pattern, c.size, { ...o, sound: c.sound });
      return;
    }
    this._mortar(pad, c.pattern, c.size, {
      palette: o.palette, sound: c.sound, lift: c.lift, pistil: o.pistil,
      dir: o.dir, speed: o.speed, flightT: o.flightT, spread: o.spread,
      burst: o.burst, comet: o.comet,
    });
  }

  // ---- cue layer: every launch is registered before it is scheduled -----

  _cue(t, pad, pattern, size, o = {}, index = 0) {
    pattern = part(pattern, index);
    if (Array.isArray(o.palette)) o = { ...o, palette: part(o.palette, index) };
    const c = {
      t, pad, pattern, size, o,
      kind: o.kind ?? 'shell',
      lift: (o.engine || o.lift) ? 1 : 0,
      sound: o.sound ?? null,
      anchor: !!o.anchor,
      exempt: pattern === 'salute', // salute chains are the point, and brief
      tBurst: t + (o.flightT ?? 2.4),
    };
    this._cues.push(c);
    return c;
  }

  /** VOLLEY — the atomic unit: N effects on one cue, staggered a few
   *  frames so the cluster blooms as one gesture. Two audible lifts max.
   *  ONE ballistic draw per volley: per-pad speed/flight draws scattered
   *  the break order and smeared the chord into an arpeggio. Pads keep
   *  the launch stagger; jitter is bounded to a fraction of ONE step so
   *  wide staggers can't invert pad order. */
  _volley(t, padIdxs, pattern, size, o = {}, stagger = 0.06) {
    const lifts = o.lifts ?? 2;
    const L = LAYERS[o.layer ?? 'mid'];
    const speed = o.speed ?? randRange(L.speed[0], L.speed[1]);
    const flightT = o.flightT ?? randRange(L.flightT[0], L.flightT[1]);
    padIdxs.forEach((p, k) => {
      this._cue(t + k * stagger + randRange(-0.25, 0.25) * stagger, p, pattern, size * randRange(0.85, 1.15), {
        ...o,
        lift: k < lifts,
        sound: o.sound !== undefined ? o.sound
          : (size > 0.75 ? 'big' : size > 0.45 ? 'med' : 'small'),
        speed,
        flightT: flightT + randRange(-0.03, 0.03),
      }, k);
    });
    return padIdxs.length;
  }

  /** SALVO — the all-pad "hit": everything inside <100 ms. Used 6-10x. */
  _salvo(t, padIdxs, pattern, size, o = {}) {
    return this._volley(t, padIdxs, pattern, size, { lifts: o.lifts ?? 3, ...o }, 0.011);
  }

  /** CHASE — running fire across the arc at a fixed 60-120 ms offset;
   *  the wave crosses the front in ~0.6-1.1 s. HK's galloping horses.
   *  One ballistic draw for the whole line: with a shared flightT the
   *  BREAKS sweep in pad order at the launch gap — per-pad flight draws
   *  were shuffling the very ripple the chase exists for. Jitter stays
   *  under half a step, so the sweep is monotonic by construction. */
  _chase(t0, gap, order, pattern, size, o = {}) {
    const L = LAYERS[o.layer ?? 'mid'];
    const speed = o.speed ?? randRange(L.speed[0], L.speed[1]);
    const flightT = o.flightT ?? randRange(L.flightT[0], L.flightT[1]);
    order.forEach((p, k) => {
      this._cue(t0 + k * gap, p, pattern, size * randRange(0.9, 1.1), {
        ...o,
        lift: k === 0 || k === order.length - 1,
        sound: o.sound ?? 'small',
        speed,
        flightT: flightT + randRange(-0.45, 0.45) * Math.min(gap, 0.07),
      }, k);
    });
    return order.length;
  }

  /** FAN — n comets in a planar crisscross fan off one pontoon pad,
   *  burst:false so they draw rising gold ribs and die without a report.
   *  ~60-90 particles per comet: the cheapest way to keep the low band
   *  alive. Alternating lean across adjacent pads weaves the lattice. */
  _fan(t, padIdx, n, spreadDeg, leanDeg, o = {}) {
    // Tilt the whole fan when its westernmost comet could cross the arch
    // silhouette from camp. Include the full angle jitter and longest flight.
    const travel = (o.speed ?? 34) * -Math.expm1(-.35 * (o.flightT ?? 1.75)) / .35;
    const room = this.pads[padIdx].x + 4;
    const west = THREE.MathUtils.radToDeg(Math.asin(Math.min(1, room / travel)));
    leanDeg = Math.max(leanDeg, spreadDeg / 2 + 1.5 - west);
    for (let k = 0; k < n; k++) {
      const a = THREE.MathUtils.degToRad(
        leanDeg + (n > 1 ? (k / (n - 1) - 0.5) * spreadDeg : 0) + randRange(-1.5, 1.5));
      const dir = new THREE.Vector3(Math.sin(a), Math.cos(a), randRange(-0.10, 0.02));
      this._cue(t + k * 0.035, padIdx, 'peony', 0.5, {
        ...o,
        dir, burst: false,
        lift: k === 0 && o.lift !== false,
        sound: null,
        speed: o.speed ?? randRange(27, 34),
        flightT: o.flightT ?? randRange(1.35, 1.75),
        comet: o.comet ?? 1.0,
      }, k);
    }
    return n;
  }

  /** MINE FRONT — ground eruptions across the pontoon row. */
  _mineFront(t, padIdxs, o = {}) {
    const lifts = o.lifts ?? 2;
    padIdxs.forEach((p, k) => {
      this._cue(t + k * 0.05 * randRange(0.6, 1.4), p, 'mine', (o.size ?? 1.0) * randRange(0.85, 1.1), {
        ...o, kind: 'mine', lift: k < lifts, sound: null, flightT: 0.9,
      }, k);
    });
    return padIdxs.length;
  }

  /**
   * The waterfall moment (kept — and featured): a line of horsetail shells
   * timed to break simultaneously, high and wide, so their trails hang as
   * one curtain, with the positional molten-sizzle loop riding the sheet.
   */
  _curtainCue(t, padIndices, size, height, colors) {
    const flightT = 2.6;
    const speed = height / 1.55; // rough inverse of the drag/gravity arc at t=2.6
    padIndices.forEach((p, k) => {
      this._cue(t + k * 0.02, p, 'waterfall', size, {
        palette: colors[k], sound: 'small', anchor: true, lift: k < 2,
        speed, flightT, spread: 0.03,
      });
    });
    // the frying-metal hush arrives WITH the break, not the launch. The
    // ~58 m sheet is not a point source: three decorrelated sizzle voices
    // (shuffle-bag variants + rate detune) spread across the pad span,
    // per-voice gain 1.1/sqrt(3) so total energy matches the old single.
    this.events.push({
      t, fn: () => {
        const a = this.pads[padIndices[0]];
        const b = this.pads[padIndices[padIndices.length - 1]];
        const poss = [0.12, 0.5, 0.88].map((u) => new THREE.Vector3(
          a.x + (b.x - a.x) * u, height * 0.6, a.z + (b.z - a.z) * u));
        this.curtains.push({ poss, delay: flightT, t: 0, dur: 9, sink: 3.5, handles: null, gain: 0.64 });
      },
    });
  }

  // Closing wave. Two different fans go up below each traveling trio.
  // Change the leading color every four beats so the waves overlap.
  _wall(t0) {
    const lines = [[SKY, ROSE, IRIS], [JADE, PINK, REEF], [IRIS, GOLD, SKY], [ROSE, REEF, PINK]];
    const shapes = [
      ['peony', 'spider', 'crackle'],
      ['ring', 'peony', 'strobe'],
      ['horsetail', 'crackle', 'spider'],
      ['spider', 'saturn', 'peony'],
    ];
    this._mineFront(t0 + 0.06, LOW, { palette: [ROSE, IRIS, SKY, IRIS, ROSE], size: 1.05, lifts: 3 });
    this._cue(t0 + 0.2, 11, 'lampare', 1, {
      palette: GOLD, sound: 'big', anchor: true, lift: true, speed: 24, flightT: 1.25,
    });
    this._salvo(t0 + 0.1, EVENS, ['peony', 'ring'], 0.62, {
      palette: [SKY, REEF, PINK, REEF, SKY], sound: 'med', layer: 'low',
    });
    this._salvo(t0 + 0.16, ODDS, 'spider', 0.95, { palette: [IRIS, ROSE, ROSE, IRIS], sound: 'med', layer: 'low' });
    const end = t0 + 12.2;
    let beat = 0;
    for (let t = t0 + 0.9; t < end; t += randRange(0.46, 0.55), beat++) {
      const base = (beat * 4) % 9;
      const trio = [base, (base + 3) % 9, (base + 6) % 9];
      const palette = lines[Math.floor(beat / 4) % lines.length];
      this._volley(t, trio, shapes[beat % 4], 0.61, {
        palette, sound: 'med', layer: beat % 2 ? 'mid' : 'low', lifts: 1,
      }, 0.055);
      if (beat % 2 === 0) {
        const wing = (beat / 2) % 5;
        this._fan(t + 0.22, 9 + wing, 5, 48, wing % 2 ? 15 : -15, { palette: palette[0] });
        this._fan(t + 0.30, 9 + ((wing + 2) % 5), 5, 48, wing % 2 ? -15 : 15, { palette: palette[1] });
      } else {
        this._mineFront(t + 0.25, [9 + (beat % 5)], { palette: palette[2], size: 0.9, lifts: 1 });
      }
      if (beat % 3 === 0 && t < end - 2.2) {
        const i = beat / 3;
        this._cue(t + 0.1, part([2, 6, 4, 0, 8], i), part(['brocade', 'willow', 'ghost'], i), 0.76, {
          palette: part([GOLD, IRIS, REEF, ROSE, JADE], i), sound: 'big', anchor: true, lift: true,
          speed: randRange(58, 64), flightT: randRange(3.2, 3.5),
        });
      }
    }
  }

  // ---- build-time sound budget ------------------------------------------

  /**
   * Deterministic demotion: bucket every one-shot play (lift at launch,
   * report at break) per second of the program; where a bucket overflows
   * the cap, demote the quietest non-anchor report one class at a time
   * (big→med→small→null) until it fits. Salute chains are exempt — their
   * seconds are the sanctioned brief peaks. The roar comes from overlap
   * of the locked samples, never from clipping the audio graph.
   */
  _applySoundBudget() {
    // a cue's TRUE voice cost: the engine's boom() tows a crackle tail
    // (+1 voice) behind crackle/multibreak breaks and a sizzle (+1) behind
    // every 'big' report (soundSize 1 > 0.7 downstream) — a budget that
    // counts those as one play is lying about the second of the break
    const voices = (c) => (!c.sound ? 0
      : (c.sound === 'big' || c.pattern === 'crackle' || c.pattern === 'multibreak') ? 2 : 1);
    const buckets = new Map();
    const get = (s) => {
      let b = buckets.get(s);
      if (!b) { b = { lifts: 0, booms: [] }; buckets.set(s, b); }
      return b;
    };
    for (const c of this._cues) {
      if (c.lift) get(Math.floor(c.t)).lifts++;
      if (c.sound) get(Math.floor(c.tBurst)).booms.push(c);
    }
    let demoted = 0;
    for (const [, b] of buckets) {
      // count-reducing demotion of the overflow (voice-weighted)
      const total = () => b.lifts + b.booms.reduce((n, c) => n + voices(c), 0);
      let guard = 200;
      while (total() > SOUND_CAP && guard-- > 0) {
        let pick = null;
        for (const c of b.booms) {
          if (c.anchor || c.exempt || !c.sound) continue;
          if (!pick || SOUND_RANK[c.sound] < SOUND_RANK[pick.sound]
            || (SOUND_RANK[c.sound] === SOUND_RANK[pick.sound] && c.size < pick.size)) pick = c;
        }
        if (!pick) break; // only anchors/salutes left — sanctioned peak
        if (pick.sound === 'small') pick.sound = null;
        else pick.sound = pick.sound === 'big' ? 'med' : 'small';
        demoted++;
      }
      // and never stack more than 5 big reports into one second — the
      // extra bigs step down to med (anchors keep their class)
      let bigs = b.booms.filter((c) => c.sound === 'big' && !c.anchor && !c.exempt);
      while (b.booms.filter((c) => c.sound === 'big').length > 5 && bigs.length) {
        bigs.sort((a, x) => a.size - x.size);
        bigs.shift().sound = 'med';
        bigs = b.booms.filter((c) => c.sound === 'big' && !c.anchor && !c.exempt);
        demoted++;
      }
    }
    // report the post-demotion profile for the QA harness — voice-weighted,
    // so the number states what the engine will actually spawn
    let maxPlays = 0;
    for (const [, b] of buckets) {
      maxPlays = Math.max(maxPlays, b.lifts + b.booms.reduce((n, c) => n + voices(c), 0));
    }
    this.soundBudget = { cap: SOUND_CAP, demoted, maxPlaysPerSec: maxPlays };
  }

  // ---- the program -------------------------------------------------------

  /** Build and start the full program. wireCurve carries the opening zap. */
  start(wireCurve) {
    if (this.running) return false;
    this.running = true;
    this.time = 0;
    this.events = [];
    this._ei = 0;
    this._cues = [];
    const at = (t, fn) => this.events.push({ t, fn });

    // --- 0-2.6s: the zap races down the wire to the battery ---
    this.sparkRun = {
      curve: wireCurve, t0: 0.15, dur: 2.45,
      sound: this.audio.play('fuse', wireCurve.getPoint(0), {
        gain: 0.9, loop: true, refDistance: 1.2, send: 0.15, rate: 1.7, hrtf: true,
      }),
    };
    const T = (s) => 2.7 + s; // program clock: scene seconds → show seconds

    // Lake overture. Chase the running spark with two interlocking
    // comet fans. A cool wave of secondary flowers opens in the pocket
    // before the first high gold shell, with the water still visible.
    const ice = { a:0x329bff, b:0x53fff0 };
    this._fan(0.10, 10, 7, 49, 16, { palette:GOLD, speed:32, comet:1.26 });
    this._fan(0.10, 12, 7, 49,-16, { palette:GOLD, speed:32, comet:1.26 });
    this._cue(0.25, 4, 'corona', 1.22, {
      palette:ice, anchor:true, engine:true, speed:50, flightT:1.52, sound:'big', tail:'glitter',
    });
    this._volley(0.65, [0,8], 'chrys', 0.75, {
      palette:GOLD, speed:37, flightT:1.65, sound:'med', spread:0.035,
    }, 0.08);
    this._mineFront(1.94, LOW, {palette:ice, size:0.6});

    // ================= SCENE 1 — "GOLDEN HERD" (0-15) =================
    // Mirrored ends around a warm core. Reverse the running colors
    // across the lake on the return pass.
    const CRIMSON = PAL('crimson gold');
    {
      // Rose peonies and cool rings frame the gold dahlia.
      this._salvo(T(0), ALL9, ['peony', 'ring'], 0.62, { palette: [REEF, IRIS, ROSE, SKY, CRIMSON, SKY, ROSE, IRIS, REEF], layer: 'mid', sound: 'med' });
      this._cue(T(0.08), 4, 'dahlia', 1.35, {
        palette: GOLD, sound: 'big', anchor: true, engine: true, tail: 'glitter',
        speed: 62, flightT: 3.4,
      });
      // herd pass 1: alternating horsetails L→R (cheap shells, ~0.9k each)
      this._chase(T(1.7), 0.08, L2R, 'horsetail', 0.42, { palette: [GOLD, PINK, IRIS], sound: 'small' });
      // hit 2: the cold answer — green sparks against blue rings — and the
      // pontoon row wakes up underneath in gold
      this._salvo(T(4), ALL9, ['crackle', 'saturn'], 0.68, { palette: [JADE, SKY, REEF, ROSE], layer: 'mid', sound: 'med' });
      this._mineFront(T(4.12), LOW, { palette: GOLD, size: 0.9 });
      // herd pass 2: back R→L, a size up
      this._chase(T(5.7), 0.08, R2L, 'horsetail', 0.48, { palette: [SKY, REEF, GOLD], sound: 'small' });
      // hit 3: the full stack — color relays, low fans weaving, a dahlia
      // and a giant spider on the shoulders (the spider is huge but ~1k)
      this._salvo(T(8), ALL9, ['ghost', 'peony'], 0.75, { palette: [CRIMSON, REEF, IRIS, PINK], layer: 'mid', sound: 'med' });
      this._fan(T(8.15), 10, 5, 52, -15, { palette: GOLD });
      this._fan(T(8.22), 12, 5, 52, 15, { palette: GOLD });
      this._cue(T(8.45), 2, 'dahlia', 1.2, {
        palette: CRIMSON, sound: 'big', anchor: true, engine: true, speed: 60, flightT: 3.3,
      });
      this._cue(T(8.6), 6, 'spider', 1.2, {
        palette: GOLD, sound: 'big', anchor: true, engine: true, speed: 60, flightT: 3.3,
      });
      // herd pass 3: outside-in pincer, the loudest
      this._chase(T(9.8), 0.07, OUTSIDE_IN, 'horsetail', 0.55, { palette: [REEF, REEF, ROSE, ROSE], sound: 'med' });
      // close the statement: a crossette pair and one spider stretched
      // across the whole arc (few stars, huge streaks — basically free)
      this._volley(T(12.4), [3, 5], 'crossette', 1.0, { palette: CRIMSON, sound: 'med' }, 0.25);
      this._cue(T(13.6), 4, 'spider', 1.3, {
        palette: GOLD, sound: 'med', lift: true, speed: 52, flightT: 2.9,
      });
    }

    // ================= SCENE 2 — "CRIMSON TIDE" (15-45) =================
    // The spectacle scene as a COLOR CONVERSATION: crimson still leads —
    // it is the tide — but every statement bar is answered by two or three
    // quicker, smaller bars in cold and gold palettes before red speaks
    // again. Bars pulse ~1.6 s (never metronomic); statement bars are the
    // big mid-band gestures, answer bars are small-quick and sometimes
    // low — the caliber contrast is what makes the pulse read as pace.
    // At the half the whole rotation shifts a family (strontium/copper/
    // brocade/teal-ember) so the scene evolves without going monochrome.
    // Anchors deliberately CONTRAST the field they land over.
    {
      const SCARLET = PAL('scarlet pink');
      // red leads, cold answers, gold glues — rotation A then B at the half
      const ROT_A = [CRIMSON, PAL('oasis teal'), SCARLET, PAL('blue gold')];
      const ROT_B = [PAL('strontium red'), PAL('copper blue'), PAL('golden brocade'), PAL('teal ember')];
      const hitTimes = [T(22.8), T(37.4)]; // the all-pad hits ARE those bars
      // PHRASING, not a metronome: two written-in rests (hold the breath,
      // then speak again — the first lands right before hit 1, so the hit
      // arrives out of silence), a lyrical window where ONE big shell owns
      // the sky, and a four-bar double-time sprint around T(32) before the
      // second rest. Scene length and the anchor cadence are untouched.
      const LYRIC = [T(23.9), T(27.1)]; // held for the lone scarlet peony
      let bar = T(15.6), k = 0, sprintBars = -1; // -1 armed, 4..1 running, 0 spent
      let rested1 = false, rested2 = false;
      while (bar < T(43.5)) {
        // a bar that would collide with an all-pad hit steps past it — the
        // hit takes that beat, the pulse never stops
        const hit = hitTimes.find((h) => Math.abs(bar - h) < 1.15);
        if (hit) bar = hit + randRange(1.2, 1.5);
        if (bar >= LYRIC[0] && bar < LYRIC[1]) bar = LYRIC[1] + randRange(0, 0.2);
        // the double-time passage: exactly FOUR bars at half stride, armed
        // by the first bar past T(30) — a window test here let a bar at
        // 30.3 stride a full 1.6 s across half the passage
        if (sprintBars < 0 && bar >= T(30.0)) sprintBars = 4;
        const sprint = sprintBars > 0;
        if (sprint) sprintBars--;
        const pal = (bar < T(30) ? ROT_A : ROT_B)[k % 4];
        const statement = k % 4 === 0; // the red bar: bigger, slower, mid band
        // odd bars borrow a pontoon pad: same volley, one break nearer the
        // camp — cheap depth the real barges get for free
        const group = k % 2 ? [...ODDS, 9 + (k % 5)] : EVENS;
        const fam = k % 5; // rotate shell families bar to bar (5 vs 4-color
        // rotation is coprime, so family x color combinations keep walking)
        // per-bar stagger phrasing: statements roll; answers land as a
        // tight hit, a normal cluster or a lazy smear — never one width
        const stag = statement ? 0.07 : sprint ? 0.03 : [0.014, 0.05, 0.12][k % 3];
        this._volley(bar, group,
          [part(['peony', 'ghost', 'crossette', 'serpents', 'dragoneggs'], fam), part(['ring','willow','peony','ghost','saturn'], fam)],
          statement && !sprint ? randRange(0.62, 0.72) : randRange(0.42, 0.52), {
            palette: [pal, part([REEF, PINK, SKY, JADE], k), pal, part([IRIS, ROSE, REEF, PINK], k), pal], layer: statement ? 'mid' : k % 3 === 2 ? 'low' : 'mid',
            sound: statement && !sprint ? 'med' : 'small',
            pistil: fam === 0 ? { color: pal.b, ratio: 0.38 } : undefined,
          }, stag);
        if (k % 2 === 0 && !sprint) {
          // the woven crisscross: adjacent pontoon pads lean opposite ways;
          // gold under the statements, the bar's color under the answers
          const lowPad = 9 + ((k / 2) | 0) % 5;
          this._fan(bar + randRange(0.9, 1.15), lowPad, 5, 52, k % 4 === 0 ? -16 : 16,
            { palette: k % 4 === 0 ? GOLD : pal });
        }
        if (k % 5 === 3) this._mineFront(bar + 0.5, [9 + (k % 5)], { palette: pal, size: 0.8, lifts: 1 });
        k++;
        bar += sprint ? randRange(0.72, 0.88) : randRange(1.45, 1.75); // on the beat, never on a grid
        // the two written rests — real holes in the pulse: one right
        // before hit 1 (the hit lands out of silence), one straight after
        // the sprint spends itself (sprint, then hold the breath)
        if (!rested1 && bar >= T(20.9)) { bar += randRange(1.2, 1.5); rested1 = true; }
        if (!rested2 && sprintBars === 0) { bar += randRange(1.2, 1.5); rested2 = true; }
      }
      // the lyrical bar: one big scarlet peony fired into the held gap —
      // the only break in its ±1.2 s window, the tide taking one breath
      this._cue(T(25.0), 4, 'peony', 1.3, {
        palette: SCARLET, sound: 'big', anchor: true, lift: true,
        speed: 58, flightT: 3.3, pistil: { color: SCARLET.b, ratio: 0.35 },
      });
      // sparse anchors: big ray shells with tremalon rise, one at a time —
      // the middle two are COLD against the warm field (contrast, the
      // thing that keeps a 30 s scene from reading as one red block)
      this._cue(T(19.6), 2, 'chrys', 1.2, {
        palette: CRIMSON, sound: 'big', anchor: true, engine: true, tail: 'glitter', speed: 60, flightT: 3.3,
      });
      this._cue(T(27.2), 6, 'dahlia', 1.15, {
        palette: PAL('oasis teal'), sound: 'big', anchor: true, engine: true, tail: 'glitter', speed: 61, flightT: 3.4,
      });
      this._cue(T(35.1), 3, 'chrys', 1.15, {
        palette: PAL('blue gold'), sound: 'big', anchor: true, engine: true, tail: 'glitter', speed: 60, flightT: 3.3,
      });
      this._cue(T(42.6), 5, 'dahlia', 1.25, {
        palette: SCARLET, sound: 'big', anchor: true, engine: true, tail: 'glitter', speed: 62, flightT: 3.4,
      });
      // two all-pad hits keep the scene honest
      this._salvo(T(22.8), ALL9, ['ring', 'willow'], 0.6, { palette: [SKY, ROSE, IRIS, REEF], layer: 'mid', sound: 'med' });
      this._salvo(T(37.4), ALL9, ['ghost', 'ring'], 0.62, { palette: [SCARLET, JADE, IRIS, SKY], layer: 'mid', sound: 'med' });
      // one rolling fireball low over the dunes to close the tide
      this._cue(T(40.9), 11, 'lampare', 1.0, {
        palette: CRIMSON, sound: 'big', anchor: true, lift: true, speed: 24, flightT: 1.3,
      });
    }

    // ================ SCENE 3 — "LANTERN GARDEN" (45-70) ================
    // The novelty scene (HK since 2018): shaped shells mid-altitude in
    // matched pairs and trios with real breathing room between gestures.
    // The garden plants the WHOLE roster — violet, emerald, teal, copper
    // blue, blue-gold, scarlet, silver — no two consecutive gestures from
    // the same family, and every 2D shell plane faces the campsite: the
    // free upgrade over the real harbour.
    {
      const VIOLET = PAL('royal violet');
      const TEAL = PAL('oasis teal');
      const BLUEGOLD = PAL('blue gold');
      // palette pivot: a ghost-shell chase — the whole line changes color
      // in mid-air, announcing the new scene's family
      this._chase(T(45.2), 0.11, L2R, 'ghost', 0.55, { palette: [VIOLET, REEF, PINK], sound: 'small' });
      // smiley trio beaming at camp
      this._volley(T(48.6), [2, 4, 6], 'smiley', 1.8, { palette: [REEF, GOLD, PINK], sound: 'med', lifts: 3 }, 0.12);
      this._mineFront(T(50.4), [11], { palette: VIOLET, size: 0.7, lifts: 1 });
      // hydrangea I: pistil rings in changing colors (NatDay 2023 scene 5)
      this._volley(T(51.5), EVENS, 'ring', 0.95, {
        palette: [JADE, IRIS, SKY, IRIS, JADE], sound: 'small', pistil: { ratio: 0.4 },
      }, 0.08);
      // twin hearts toward camp, then a smaller echo pair
      this._volley(T(54.8), [3, 5], 'heart', 1.85, { palette: PAL('scarlet pink'), sound: 'med', lifts: 2 }, 0.1);
      this._volley(T(56.4), [2, 6], 'heart', 1.35, { palette: [IRIS, PINK], sound: 'small', lifts: 1 }, 0.1);
      this._volley(T(57.7), [0, 8], 'peony', 0.45, { palette: PAL('copper blue'), sound: 'small' }, 0.15);
      // silver corkscrews and butterflies — the silent novelties (the
      // butterflies in teal-over-ember, not more violet)
      this._volley(T(58.6), [1, 7], 'tourbillon', 1.3, { palette: PAL('silver'), sound: null }, 0.15);
      this._volley(T(59.5), [3, 5], 'farfalle', 1.3, { palette: PAL('teal ember'), sound: null }, 0.2);
      // emerald go-getters wriggle through the gap before the stars land
      this._volley(T(60.9), [1, 7], 'serpents', 0.9, {
        palette: PAL('barium emerald'), sound: 'small', speed: 46, flightT: 2.2,
      }, 0.2);
      // five-pointed stars across the full width
      this._volley(T(61.7), [2, 4, 6], 'star5', 1.75, { palette: [ROSE, SKY, GOLD], sound: 'med', lifts: 3 }, 0.12);
      // a fish shell swims across the gap
      this._cue(T(63.2), 3, 'fish', 1.0, { palette: TEAL, sound: null, speed: 46, flightT: 2.4, lift: true });
      // hydrangea II + a saturn pair in blue-gold
      this._volley(T(64.2), ODDS, 'ring', 0.9, {
        palette: [PINK, REEF, REEF, PINK], sound: 'small', pistil: { ratio: 0.4 },
      }, 0.08);
      this._volley(T(65.6), [2, 6], 'saturn', 1.1, { palette: BLUEGOLD, sound: 'med' }, 0.3);
      this._mineFront(T(66.4), [9, 13], { palette: BLUEGOLD, size: 0.7, lifts: 1 });
      // bees: a frantic little gold swarm under the closing tableau
      this._cue(T(66.9), 4, 'bees', 1.0, { palette: GOLD, sound: null, speed: 40, flightT: 2.2, lift: true });
      // the tableau: five shapes alight at once, then breathe out
      this._cue(T(68.0), 4, 'smiley', 1.85, { palette: VIOLET, sound: 'med', lift: true, speed: 44, flightT: 2.4 });
      this._volley(T(68.1), [2, 6], 'heart', 1.5, { palette: PAL('scarlet pink'), sound: 'small', lifts: 1 }, 0.06);
      this._volley(T(68.2), [0, 8], 'star5', 1.5, { palette: PAL('strontium red'), sound: 'small', lifts: 1 }, 0.06);
    }

    // ================= SCENE 4 — "DESERT SEA" (70-90) =================
    // Two cool curtains cross behind a single huge segmented flower.
    // Echo its petals with two quieter orbit pairs at the waterline.
    {
      this._cue(T(70.3), 4, 'flare', 1, { palette: REEF, sound: null, speed: 60, flightT: 3.3, lift: true });
      this._mineFront(T(71.6), LOW, { palette: [IRIS, SKY, PINK, SKY, IRIS], size: 0.75, lifts: 1 });
      this._volley(T(72.9), [2, 6], ['strobewillow', 'willow'], 1.06, {
        palette: [REEF, IRIS], sound: 'small', lifts: 2,
      }, 0.42);
      this._cue(T(76.5), 4, 'prism', 1.9, {
        palette: PINK, sound: 'big', anchor: true, engine: true, tail: 'glitter', speed: 66, flightT: 3.7,
      });
      this._volley(T(79.8), [0, 8], 'saturn', 0.78, {
        palette: [SKY, ROSE], layer: 'low', sound: 'small', lifts: 1,
      }, 0.28);
      this._curtainCue(T(81.5), EVENS, 1.15, 58, [IRIS, SKY, REEF, SKY, IRIS]);
      this._volley(T(83.4), [3, 5], ['ring', 'ghost'], 0.9, {
        palette: [GOLD, PINK], layer: 'mid', sound: 'small', lifts: 1,
      }, 0.35);
      this._curtainCue(T(85.2), ODDS, 0.84, 46, [PINK, ROSE, ROSE, PINK]);
      this._cue(T(86.0), 4, 'strobewillow', 0.8, { palette: REEF, sound: null, speed: 42, flightT: 2.3 });
      this._volley(T(87.5), [2, 6], ['waterfall', 'willow'], 0.75, {
        palette: [REEF, SKY], sound: 'small', lifts: 1, speed: 36, flightT: 2.3, spread: 0.04,
      }, 0.75);
    }

    // ================ SCENE 5 — "THE GATHERING" (90-120) ================
    // The build: ripple chases with the interval shrinking every pass,
    // altitude layers stacking one by one, novelty textures (bees, fish,
    // dragon eggs, thousand-bloom) threaded through, and a closing
    // accelerando that halves the volley interval until it's continuous.
    {
      // pass 1 waits for curtain 1's 7-second stars to die (~92) — peony,
      // not brocade, and light: the ring cursor laps every ~96k spawns,
      // so heavy fire here would wrap onto the curtain while it still hangs
      this._chase(T(92.2), 0.12, L2R, ['crackle', 'ring'], 0.55, { palette: [ROSE, IRIS, GOLD], sound: 'small' });
      this._chase(T(94.4), 0.10, R2L, ['peony', 'strobe'], 0.58, { palette: [REEF, JADE, SKY], sound: 'small' });
      this._cue(T(95.2), 3, 'bees', 1.0, { palette: GOLD, sound: null, speed: 42, flightT: 2.3, lift: true });
      this._cue(T(95.9), 5, 'fish', 1.0, { palette: PAL('copper blue'), sound: null, speed: 44, flightT: 2.4 });
      this._chase(T(96.7), 0.09, OUTSIDE_IN, 'ghost', 0.62, { palette: [IRIS, REEF, PINK, SKY], sound: 'small' });
      // second layer joins: fans weaving under the chases
      this._fan(T(96.9), 10, 5, 48, -14, { palette: GOLD });
      this._fan(T(97.0), 12, 5, 48, 14, { palette: GOLD });
      // all-pad hit + mines — the opening's crimson comes back for one bar
      this._salvo(T(99.4), ALL9, ['peony', 'saturn'], 0.65, { palette: [CRIMSON, REEF, ROSE, SKY], layer: 'mid', sound: 'med' });
      this._mineFront(T(99.5), [10, 12], { palette: GOLD, size: 0.9, lifts: 1 });
      // Wide spiders crossed with tilted rings.
      this._chase(T(100.9), 0.08, L2R, ['spider', 'ring'], 0.8, { palette: [GOLD, IRIS, REEF, PINK], sound: 'small' });
      // dragon eggs crackle texture, teal over ember
      this._cue(T(102.5), 2, 'dragoneggs', 1.0, { palette: PAL('teal ember'), sound: null, speed: 44, flightT: 2.3, lift: true });
      this._cue(T(103.2), 6, 'dragoneggs', 1.0, { palette: PAL('teal ember'), sound: null, speed: 44, flightT: 2.3 });
      // Leave more room around re-breaking crossettes.
      this._chase(T(104), 0.14, [8, 6, 4, 2, 0], ['crossette', 'willow'], 0.62, {
        palette: [SKY, PINK, GOLD, IRIS, JADE], sound: 'small',
      });
      // thousand-bloom: dim ember cloud, then every ember pops at once —
      // fired into a held gap so the synchronized pop owns the sky
      this._cue(T(106.6), 4, 'thousandbloom', 1.1, {
        palette: IRIS, sound: 'med', anchor: true, lift: true, speed: 56, flightT: 3.0,
      });
      this._chase(T(108.5), 0.07, OUTSIDE_IN, ['crackle', 'horsetail'], 0.6, { palette: [PINK, SKY, REEF, ROSE], sound: 'small' });
      // all-pad hit + the first pre-finale thunderclap
      this._salvo(T(110.7), ALL9, ['ring', 'peony'], 0.68, { palette: [JADE, IRIS, SKY, ROSE], layer: 'mid', sound: 'med' });
      this._cue(T(110.9), 4, 'salute', 0.7, { sound: 'big', lift: true, speed: 44, flightT: 2.1 });
      this._volley(T(112.1), [2, 6], ['thousandbloom', 'prism'], 1.0, { palette: [SKY, PINK], sound: 'med', lifts: 2 }, 0.15);
      // accelerando: trio volleys, interval 1.5 → 0.28 s — the herd breaks
      // into a stampede and hands off to the finale at full gallop
      let t = T(113.5), gap = 1.5, w = 0;
      while (t < T(119.7)) {
        const base = (w * 4) % 9;
        this._volley(t, [base, (base + 3) % 9, (base + 6) % 9], ['peony', w % 2 ? 'ghost' : 'ring', 'spider'], 0.51, {
          palette: w % 2 ? [ROSE, SKY, REEF] : [JADE, PINK, IRIS], layer: w % 3 === 2 ? 'low' : 'mid', sound: 'small', lifts: 1,
        }, 0.04);
        if (w % 2 === 1) this._fan(t + 0.15, 9 + w % 5, 4, 42, w % 4 === 1 ? 13 : -13, { palette: GOLD });
        t += gap;
        gap = Math.max(0.34, gap * 0.72);
        w++;
      }
      this._cue(T(115.9), 3, 'salute', 0.7, { sound: 'big', lift: true, speed: 44, flightT: 2.1 });
      this._cue(T(118.3), 5, 'salute', 0.75, { sound: 'big', lift: true, speed: 44, flightT: 2.1 });
    }

    // ============ SCENE 6 — "SUNRISE AT MIDNIGHT" (120-150) ============
    // Finale, three stages per the harbour anatomy: ripple build → 2.5 s
    // of genuine dead air → the full-color wave for twelve seconds → a
    // thirty-salute terminal ripple over three giant crowns → hard cut.
    // ~45% of the show's launch events live in these thirty seconds.
    {
      // Stage 1 (120-126.8): continuous ripple barrages, interval 0.58 →
      // 0.30 s, volleys of 2-3. Long-lived brocade only early and rarely —
      // the last three seconds are short-lived peony/spider so the sky can
      // actually go dark for the silence beat (and so the accelerando's
      // pileup doesn't ride the ring into the wall).
      let t = T(120.4), gap = 0.62, w = 0;
      while (t < T(126.8)) {
        const base = (w * 2) % 9;
        const late = t > T(124);
        const pat = w % 4 === 3 ? 'spider' : (!late && w % 4 === 1 ? 'brocade' : 'peony');
        const pads = w % 2 ? [base, (base + 4) % 9, (base + 7) % 9] : [base, (base + 5) % 9];
        this._volley(t, pads, [pat, late ? 'crackle' : 'saturn'], pat === 'spider' ? 0.8 : 0.51, {
          palette: w % 2 ? [IRIS, REEF, ROSE] : [SKY, PINK], layer: w % 3 === 0 ? 'low' : 'mid', sound: 'small', lifts: 1,
        }, 0.04);
        if (w % 3 === 0) {
          this._fan(t + 0.15, 9 + ((w / 3) | 0) % 5, 4, 40, ((w / 3) | 0) % 2 ? 12 : -12, { palette: GOLD });
        }
        t += gap;
        gap = Math.max(0.30, gap * 0.90);
        w++;
      }
      // SILENCE (126.8-131.7): nothing. The last break fades ~129.3 and
      // the desert gets 2.5 s of real dark — the wall lands because of it.
      // (The 14 lift thumps at 131.7 firing in the dark are the tease.)
      // The ambience beds duck ~5 dB under the wall and the salutes — the
      // finale owns the noise floor, the wind comes back with the dark.
      at(T(131.5), () => this.audio.duckAmbience?.(20));
      this._wall(T(131.7));
      // Stage 3 (144-148): the terminal salvo — three giant crowns to max
      // altitude, then thirty salutes rippling L→R→L→outside-in across
      // the arc OVER the wall's afterglow, sizes ramping. Salute chain is
      // exempt from demotion: it IS the point. The crowns are staggered
      // ~1.3 s so their breaks (17k + 2×10k stars) land in different
      // seconds — center crown blooms first, the twins bloom higher into
      // the back half of the chain.
      const t3 = T(144.0);
      this._cue(t3 + 0.05, 4, 'kamuro', 2.0, {
        palette: GOLD, sound: 'big', anchor: true, engine: true, tail: 'glitter', speed: 66, flightT: 3.3,
      });
      this._cue(t3 + 1.70, 1, 'dahlia', 1.25, {
        palette: REEF, sound: 'big', anchor: true, engine: true, speed: 63, flightT: 3.3,
      });
      this._cue(t3 + 1.85, 7, 'dahlia', 1.25, {
        palette: PINK, sound: 'big', anchor: true, engine: true, speed: 63, flightT: 3.3,
      });
      const ripple = [...L2R, ...R2L, ...OUTSIDE_IN];
      ripple.forEach((p, k) => {
        // reports alternate big/med: at 0.12 s spacing the ear hears one
        // accelerating thunder roll either way, but half the pileup — 30
        // simultaneous big-class voices (each towing a crackle tail) were
        // overloading the audio thread into dropouts on Quest. The final
        // two step down to med so the crescendo HANDS OFF to the triple
        // instead of stepping on it.
        this._cue(t3 + 0.35 + k * 0.12, p, 'salute', 0.55 + 0.3 * (k / ripple.length), {
          palette: PAL('silver'),
          sound: k >= ripple.length - 2 ? 'med' : k % 2 ? 'med' : 'big',
          lift: k % 3 === 0,
          speed: randRange(41, 46), flightT: randRange(2.0, 2.3),
        });
      });
      // the last word: a tight center triple, biggest reports of the night,
      // held until ~1.1 s AFTER the ripple's last report has rolled off —
      // fired inside the tail it was three more raindrops, not a last word
      [3, 5, 4].forEach((p, k) => {
        this._cue(t3 + 4.9 + k * 0.22, p, 'salute', 0.95, {
          palette: PAL('silver'), sound: 'big', lift: true, speed: 45, flightT: 2.3,
        });
      });
      // HARD CUT: last launch ≈ 149.3, last report ≈ 151.6 — then nothing
      // but glitter fallout and the echo rolling off the dunes. Black.
    }

    // ---- budget pass + freeze ----
    this._applySoundBudget();
    this._cues.sort((a, b) => a.t - b.t);
    this.cues = this._cues;
    for (const c of this._cues) at(c.t, () => this._fire(c));
    this.events.sort((a, b) => a.t - b.t);
    // duration follows the program — last scheduled report plus fallout,
    // then the desert gets quiet. Derived, so a re-cut of the finale can
    // never silently truncate the show again.
    let lastBurst = 0;
    for (const c of this._cues) lastBurst = Math.max(lastBurst, c.tBurst ?? c.t);
    this.duration = lastBurst + 4.0;
    return true;
  }

  update(dt, time) {
    if (!this.running) return;
    this.time += dt;

    while (this._ei < this.events.length && this.events[this._ei].t <= this.time) {
      this.events[this._ei++].fn();
    }

    // the zap: a knot of sparks racing along the wire toward the battery
    const run = this.sparkRun;
    if (run) {
      const n = (this.time - run.t0) / run.dur;
      if (n >= 1) {
        run.sound?.stop(0.15);
        this.sparkRun = null;
      } else if (n >= 0) {
        // ease in — it accelerates as it goes, like a burning fuse in a hurry
        const p = run.curve.getPoint(Math.pow(n, 0.8), _sparkPos);
        run.sound?.setPosition(p);
        const pool = this.fw.pool;
        const px = p.x, py = p.y, pz = p.z;
        // Keep a legible hot point all the way out to the pontoons.
        // Two little falling embers trail it, using the same three slots.
        const size = .035 + .0055*Math.hypot(px-4,pz);
        let core = true;
        pool.spawn(3, (i) => {
          if (core) {
            core = false;
            pool.set(i,px,py+.036,pz,0,.19,0,2.5,1.64,.67,time,.13,size*2,.12,1.4,0);
            return;
          }
          pool.set(i,
            px,py+.025,pz,randRange(-.74,.74),randRange(.4,1.6),randRange(-.74,.74),
            1.8,.73,.19,time,randRange(.16,.38),size*randRange(.36,.79),.49,2.4,0);
        });
      }
    }

    // waterfall sizzle loops: wait out the shells' flight, then ride the
    // sheet down and fade with it — three voices per curtain, one span
    for (let i = this.curtains.length - 1; i >= 0; i--) {
      const c = this.curtains[i];
      if (c.delay > 0) {
        c.delay -= dt;
        if (c.delay > 0) continue;
        c.handles = c.poss.map((p) => {
          const dist = this.audio.listenerPos.distanceTo(p);
          return this.audio.play('waterfall', p, {
            gain: 0.001, loop: true, refDistance: 30, send: 0.5,
            lowpass: Math.max(1400, 9000 - dist * 55),
            rate: randRange(0.90, 1.04),
          });
        }).filter(Boolean);
        if (!c.handles.length) { this.curtains.splice(i, 1); continue; }
        for (const h of c.handles) h.setGain(c.gain);
      }
      c.t += dt;
      for (let j = 0; j < c.poss.length; j++) {
        c.poss[j].y -= c.sink * dt;
        c.handles[j]?.setPosition(c.poss[j]);
      }
      if (c.t > c.dur) {
        for (const h of c.handles) h.stop(1.2);
        this.curtains.splice(i, 1);
      } else if (c.dur - c.t < 2.5) {
        const g = c.gain * (c.dur - c.t) / 2.5;
        for (const h of c.handles) h.setGain(g);
      }
    }

    if (this._ei >= this.events.length && this.time >= this.duration) {
      this.stop();
    }
  }

  // Leave airborne shells to finish naturally, cancel the remaining cues.
  stop() {
    if (!this.running) return;
    this.running = false;
    this.sparkRun?.sound?.stop(0.15);
    this.sparkRun = null;
    for (const c of this.curtains) for (const h of c.handles ?? []) h.stop(0.5);
    this.curtains.length = 0;
    this.onEnd?.();
  }
}
