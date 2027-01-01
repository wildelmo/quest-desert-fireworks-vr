// Shared instrument artwork and hit coordinates, in panel pixels.
import * as THREE from 'three';

export const VIEWS = ['camp', 'bunker', 'deck', 'ridge', 'ship'];
export const PAYLOADS = ['Heart', 'Orbit', 'Prism'];
export const LABELS = { camp: 'Camp', bunker: 'Pad', deck: 'Tower', ridge: 'Shore', ship: 'Ship', foot: 'Base' };
export const W = 1280,
  H = 520;
const ivory = '#ffe9c2',
  aqua = '#6cfff1',
  gold = '#ffc05a';
const balls = [94, 216, 338];

// Normalized landing scope. The screen and physical console both use the
// same frame as the active steering input, including the angled lift desk.
export function landingMark(back, angle) {
  const { x, z } = back;
  const distance = Math.hypot(x, z);
  const range = Math.max(14, distance);
  return {
    x: (x * Math.cos(angle) - z * Math.sin(angle)) / range,
    y: (x * Math.sin(angle) + z * Math.cos(angle)) / range,
    distance,
  };
}

export function panelKey(x, y) {
  if (y > 373 && y < 495 && x >= 382 && x < 902) return VIEWS[Math.floor((x - 382) / 104)];
  if (y < 194 && y > 47 && x < 407) {
    const i = balls.findIndex((cx) => Math.abs(x - cx) < 60);
    if (i >= 0) return PAYLOADS[i];
  }
  if (x > 1120 && y < 105) return 'foot';
  return null;
}

// The caps share the dynamic map, so the five keys and three curved lenses
// cost a single draw with the rest of the control panel.
export function panelGeometry() {
  const xyz = [],
    uv = [],
    indices = [];
  function vertex(x, y, z) {
    xyz.push((x - W / 2) * 0.001, (H / 2 - y) * 0.001, z);
    uv.push(x / W, 1 - y / H);
    return uv.length / 2 - 1;
  }
  function rect(x, y, w, h, z) {
    const a = vertex(x, y, z);
    vertex(x + w, y, z);
    vertex(x + w, y + h, z);
    vertex(x, y + h, z);
    indices.push(a, a + 2, a + 1, a, a + 3, a + 2);
  }
  rect(0, 0, W, H, 0);
  for (let i = 0; i < 5; i++) rect(387 + i * 104, 382, 94, 100, 0.009);
  for (const x of balls) {
    const n = 16;
    for (let j = 0; j <= 4; j++) {
      const t = (j * Math.PI) / 8;
      for (let i = 0; i < n; i++) {
        const a = (i * Math.PI * 2) / n,
          r = 49 * Math.sin(t);
        const b = vertex(x + r * Math.cos(a), 120 + r * Math.sin(a), 0.003 + 0.042 * Math.cos(t));
        if (j) {
          const c = i === n - 1 ? b - n + 1 : b + 1;
          indices.push(b - n, c, b, b - n, c - n, c);
        }
      }
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    .setIndex(indices);
}

export function paintPanel(g, site, lines, hover, ready) {
  const { state, payload, back } = site;
  function rect(x, y, w, h, r, c) {
    g.fillStyle = c;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  }
  function label(text, x, y, size, c, max = 1200) {
    g.fillStyle = c;
    g.font = 'bold ' + size + 'px "DM Sans", sans-serif';
    g.fillText(text, x, y, max);
  }
  function disc(x, y, r, c) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = c;
    g.fill();
  }
  function lamp(x, y, r, c) {
    g.shadowColor = c;
    g.shadowBlur = 12;
    disc(x, y, r, c);
    g.shadowBlur = 0;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const paint = g.createLinearGradient(0, 0, 32, H);
  paint.addColorStop(0, '#285264');
  paint.addColorStop(0.45, '#142e39');
  paint.addColorStop(1, '#0c2029');
  rect(0, 0, W, H, 0, '#cab28b');
  rect(6, 6, W - 12, H - 12, 20, '#472f21');
  rect(9, 9, W - 18, H - 18, 17, paint);
  for (const x of [26, W - 26])
    for (const y of [26, H - 26]) {
      disc(x, y, 8, '#0c131c');
      disc(x - 1, y - 1, 6, '#a99d80');
      rect(x - 5, y - 1, 9, 2, 1, '#463931');
    }
  rect(405, 9, 470, 64, 12, '#06313c');
  g.fillStyle = ivory;
  g.font = 'italic 42px Anton, Impact, sans-serif';
  g.fillText('✦   S T A R D U S T   0 7', 640, 44, 425);
  rect(410, 77, 460, 280, 23, '#967459');
  rect(415, 82, 450, 270, 20, '#070e14');
  rect(429, 96, 422, 97, 12, '#211207');
  g.shadowColor = '#ff7800';
  g.shadowBlur = 12;
  g.font = 'bold 77px monospace';
  g.fillStyle = lines[2];
  g.fillText(lines[0], 640, 151, 400);
  g.shadowBlur = 0;
  const t =
    state === 'count'
      ? 0
      : state === 'flight'
        ? site.flight.t / 65
        : state === 'coast'
          ? 0.52 + site.clock / 100
          : state === 'return'
            ? 0.66 + Math.min(1, back.t / 24) * 0.34
            : state === 'caught'
              ? 1
              : 0;
  const height = (u) => 263 - 49 * Math.sin(u * Math.PI);
  g.setLineDash([5, 7]);
  g.strokeStyle = '#81ede6';
  g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i <= 50; i++) g.lineTo(456 + (368 * i) / 50, height(i / 50));
  g.stroke();
  g.setLineDash([]);
  lamp(456 + t * 368, height(t), 7, gold);
  label(lines[1], 640, 310, 25, ivory, 406);
  for (let i = 0; i < 5; i++) {
    const x = 387 + i * 104,
      id = VIEWS[i],
      on = site.spot?.id === id;
    rect(x - 4, 377, 102, 115, 10, '#020909');
    rect(x, 382, 94, 100, 10, on ? '#167f7c' : '#906139');
    rect(x + 3, 385, 88, 87, 9, on ? aqua : hover === id ? '#ffb554' : ivory);
    label(LABELS[id].toUpperCase(), x + 47, 431, 24, '#101d24', 83);
  }
  balls.forEach((x, i) => {
    const c = ['#de202a', '#04acb8', '#8341d2'][i],
      on = i === payload;
    if (on || hover === PAYLOADS[i]) lamp(x, 120, 59, on ? aqua : gold);
    disc(x, 120, 55, '#c28543');
    disc(x, 120, 51, '#141013');
    const grad = g.createRadialGradient(x - 19, 95, 2, x, 120, 50);
    grad.addColorStop(0, '#fff8e0');
    grad.addColorStop(0.36, c);
    grad.addColorStop(0.75, c);
    grad.addColorStop(1, '#261020');
    disc(x, 120, 49, grad);
    if (i === 1) {
      disc(x, 120, 16, ivory);
      g.strokeStyle = gold;
      g.lineWidth = 5;
      g.beginPath();
      g.ellipse(x, 120, 33, 10, -0.45, 0, Math.PI * 2);
      g.stroke();
    } else label(i === 0 ? '♥' : '✦', x, 124, 51, ivory);
  });
  label('PAYLOAD    /    ' + PAYLOADS[payload].toUpperCase(), 214, 210, 24, ivory);
  rect(55, 255, 277, 178, 50, '#a87845');
  rect(62, 263, 263, 164, 45, '#0d1013');
  for (let i = 0; i < 7; i++) rect(86 + i * 36, 284, 5, 26, 1, ready ? gold : '#545452');
  label('L A U N C H', 195, 469, 28, ready ? ivory : '#998b82');
  const x = 1011,
    y = 151;
  disc(x, y, 119, '#b99360');
  disc(x, y, 113, '#061c22');
  g.lineWidth = 2;
  g.strokeStyle = '#26908d';
  for (const r of [32, 65, 97]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
  }
  rect(x - 102, y, 204, 2, 0, '#57d1cb');
  rect(x, y - 102, 2, 204, 0, '#57d1cb');
  if (site.canFly) {
    // Use the same coordinate frame as the joystick, even on the far shore.
    const mark = landingMark(back, site.console.root.rotation.y - site.root.rotation.y);
    lamp(x + mark.x * 92, y + mark.y * 92, 9, mark.distance < 3.6 ? aqua : gold);
  } else lamp(x, y, 6, aqua);
  rect(1147, 42, 98, 57, 8, hover === 'foot' ? '#b67933' : '#12212b');
  label('BASE', 1196, 71, 22, ivory);
  label(site.pilot ? 'MANUAL' : site.canFly ? 'GRAB STICK' : 'LANDING', 1005, 465, 23, site.canFly ? aqua : ivory);
  label(site.guardUp ? 'PRESS AGAIN' : 'ABORT', 1188, 465, 22, site.canAbort ? '#ff9675' : ivory, 119);
}
