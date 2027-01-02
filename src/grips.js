// Coordinates in the palm frame: -Z follows the index finger, +Y is
// toward the thumb and +X is the back of a right glove. Mirror for the left.
import * as T from 'three';

const tip = new T.Vector3();
const bend = new T.Euler();

export function alignPalm(palm, grip, pointer) {
  // WebXR's grip axis runs along a handle. The pointing ray is usually
  // about 45 degrees lower on Touch. Use the actual relation on this device.
  if (pointer.visible && grip.visible)
    palm.quaternion.copy(grip.quaternion).invert().multiply(pointer.quaternion);
}

export function flyerGrip(boom, handedness, position, rotation) {
  const s = handedness === 'left' ? -1 : 1;
  if (!boom) {
    // The thumb and index finger support the keel just behind the cockpit.
    rotation.setFromEuler(bend.set(0.028, 0, 0));
    position.set(0, 0.09, -0.055);
    return;
  }
  // The chrome band at 93% of the span is the pinch point. Keep the
  // opposite blade outside the sightline, leaning out of the vertical.
  rotation.setFromEuler(bend.set(-0.32, 0, s * 1.3, 'XYZ'));
  tip.set(-s * 0.245, 0, 0.11).applyQuaternion(rotation);
  position.set(0, 0.038, -0.053).sub(tip);
}

// Build the same topology for each pose. Only the morph weights change at
// runtime, including when the trigger curls just the index finger.
const leather = 0x945a3b,
  seam = 0x342835,
  panel = 0xc28855,
  trim = 0xffbf69;
const axis = new T.Vector3(0, 1, 0);
function gloveShape(pose) {
  const positions = [],
    colors = [],
    indices = [];
  function tube(path, sides = 8) {
    const base = positions.length / 3,
      tangent = new T.Vector3(),
      u = new T.Vector3(),
      v = new T.Vector3();
    const prev = new T.Vector3(),
      q = new T.Quaternion(),
      c = new T.Color();
    const points = path.map(([x, y, z]) => new T.Vector3(x, y, z));
    for (let i = 0; i < path.length; i++) {
      const [x, y, z, r, h, tone] = path[i];
      tangent.subVectors(points[Math.min(i + 1, path.length - 1)], points[Math.max(i - 1, 0)]).normalize();
      if (i === 0) u.crossVectors(tangent, axis).normalize();
      else u.applyQuaternion(q.setFromUnitVectors(prev, tangent));
      v.crossVectors(tangent, u);
      prev.copy(tangent);
      c.setHex(tone);
      for (let j = 0; j < sides; j++) {
        const a = (j * Math.PI * 2) / sides,
          dx = r * Math.cos(a),
          dy = h * Math.sin(a);
        positions.push(
          (x + dx * u.x + dy * v.x) * 0.001,
          (y + dx * u.y + dy * v.y) * 0.001,
          (z + dx * u.z + dy * v.z) * 0.001,
        );
        colors.push(c.r, c.g, c.b);
        if (i === 0) continue;
        const start = base + (i - 1) * sides;
        const l = start + j,
          next = start + ((j + 1) % sides);
        indices.push(l, next, l + sides, next, next + sides, l + sides);
      }
    }
  }
  // Short gauntlet, ribbed cuff and the padded back of the hand.
  tube(
    [
      [9, -14, 101, 0.1, 0.1, seam],
      [9, -14, 106, 24, 27, seam],
      [9, -14, 115, 27, 31, leather],
      [9, -14, 116, 31, 35, panel],
      [9, -14, 114, 34, 38, seam],
      [10, -13, 109, 35, 39, leather],
      [11, -13, 95, 34, 38, leather],
      [11, -13, 94, 35, 39, trim],
      [11, -13, 91, 35, 39, trim],
      [11, -13, 90, 35, 39, seam],
      [12, -12, 74, 32, 36, seam],
      [13, -12, 72, 29, 34, leather],
      [14, -9, 53, 26, 39, panel],
      [17, -4, 29, 24, 45, leather],
      [20, 0, 5, 20, 47, leather],
      [21, 0, -10, 17, 45, panel],
      [22, 0, -16, 11, 41, seam],
      [22, 0, -18, 0.01, 0.01, leather],
    ],
    12,
  );
  for (let finger = 0; finger < 4; finger++) {
    const index = finger === 0,
      little = finger === 3;
    const y = [32, 11, -10, -30][finger],
      l = [0.95, 1, 0.94, 0.78][finger],
      r = little ? 9 : 10.5;
    const curl = pose === 'pinch' || pose === 'keel' || pose === 'grip' || (pose === 'trigger' && index);
    let path;
    if (index && pose === 'pinch')
      path = [
        [23, 31, -5],
        [32, 31, -31],
        [30, 31, -47],
        [24, 32, -55],
        [18, 34, -55],
        [12, 35, -53],
      ];
    else if (index && pose === 'keel')
      path = [
        [23, 31, -5],
        [32, 33, -28],
        [31, 34, -48],
        [25, 34, -59],
        [17, 34, -61],
        [11, 34, -60],
      ];
    else if (pose === 'cup')
      path = [
        [24, 0, -5],
        [17, 0, -28],
        [-1, 0, -50],
        [-16, 0, -62],
        [-26, 0, -67],
        [-31, 0, -68],
      ];
    else if (curl)
      path = [
        [24, 0, -5],
        [19, 0, -26],
        [6, 0, -34],
        [-13, 0, -31],
        [-24, 0, -19],
        [-25, 0, -10],
      ];
    else if (index)
      path = [
        [24, 0, -5],
        [23, 0, -35],
        [22, 0, -51],
        [21, 0, -70],
        [19, 0, -83],
        [18, 0, -90],
      ];
    else
      path = [
        [24, 0, -5],
        [22, 0, -32],
        [15, 0, -46],
        [2, 0, -62],
        [-12, 0, -67],
        [-19, 0, -67],
      ];
    tube(
      path.map(([x, py, z], i) => {
        const size = r * [1.2, 1, 0.92, 0.89, 0.8, 0.03][i];
        return [x, py || y, z * l, size, size * 0.94, [panel, leather, seam, leather, panel, panel][i]];
      }),
    );
  }
  const thumb =
    pose === 'pinch' || pose === 'keel'
      ? [
          [4, 14, 42],
          [-11, 25, 23],
          [-25, 33, 0],
          [-29, 39, -21],
          [-22, 42, -43],
          [-14, 42, -54],
          [-9, 41, -56],
        ]
      : pose === 'cup'
        ? [
            [4, 14, 42],
            [-15, 21, 27],
            [-31, 29, 14],
            [-48, 36, -3],
            [-59, 41, -12],
            [-68, 46, -18],
            [-74, 48, -20],
          ]
        : pose === 'grip'
          ? [
              [4, 14, 42],
              [-9, 25, 26],
              [-24, 32, 10],
              [-31, 31, -6],
              [-31, 20, -16],
              [-28, 11, -20],
              [-25, 6, -20],
            ]
          : [
              [4, 14, 42],
              [-11, 25, 26],
              [-23, 35, 10],
              [-31, 43, -4],
              [-34, 49, -15],
              [-36, 55, -24],
              [-37, 57, -31],
            ];
  tube(
    thumb.map(([x, y, z], i) => {
      const rad = [21, 19, 15, 13, 12, 10, 0.1][i];
      return [x, y, z, rad, rad, [leather, leather, panel, seam, leather, panel, panel][i]];
    }),
  );
  const geo = new T.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

let gloveGeometry;
export function buildGlove() {
  if (!gloveGeometry) {
    gloveGeometry = gloveShape('open');
    const poses = ['grip', 'pinch', 'keel', 'cup', 'trigger'].map(gloveShape);
    for (const key of ['position', 'normal'])
      gloveGeometry.morphAttributes[key] = poses.map((g) => g.attributes[key]);
  }
  const group = new T.Group();
  const glove = new T.Mesh(
    gloveGeometry,
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.76,
      emissive: 0x452d23,
      emissiveIntensity: 0.66,
    }),
  );
  glove.name = 'Flight glove';
  const tab = new T.Mesh(
    new T.BoxGeometry(0.022, 0.008, 0.009),
    new T.MeshBasicMaterial({ color: trim, toneMapped: false }),
  );
  tab.position.set(0.009, 0.022, 0.084);
  group.add(glove, tab);
  group.indicator = tab.material.color;
  return group;
}

export function flexGlove(glove, held, plunger, gp, dt) {
  const weights = glove.children[0].morphTargetInfluences;
  const pose = held?.flyer ? (held.boom ? 1 : 2) : held?.orb ? 3 : held || plunger ? 0 : -1;
  const grip = gp.buttons?.[1]?.value ?? 0,
    trigger = gp.buttons?.[0]?.value ?? 0;
  const k = 1 - Math.exp(-dt * 42);
  for (let i = 0; i < weights.length; i++) {
    const v = pose >= 0 ? +(i === pose) : i === 0 ? grip : i === 4 ? trigger * (1 - grip) : 0;
    weights[i] += (v - weights[i]) * k;
  }
}
