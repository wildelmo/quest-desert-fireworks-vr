// The four Desert Bloom tin toys. Model space runs from the base at 0
// to the tip at 6.5, with the decorated face looking down the +Z axis.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { print, star, lettering } from './stand.js';

const TAU = Math.PI * 2;
const gold = 0xffa62e,
  chrome = 0xe7efff,
  cream = 0xffedc5;
const red = 0xc60914,
  teal = 0x007d86,
  blue = 0x123eae,
  pink = 0xea106d;

// Each quadrant of one atlas holds the lithography for a different toy.
// The narrow unprinted margin next to Crown also colors the plain metal.
function lithography() {
  return print(1024, 1024, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 1024, 1024);
    function panel(x, y, ink, name, paint) {
      g.save();
      g.translate(x, y);
      g.beginPath();
      g.rect(0, 0, 512, 512);
      g.clip();
      g.fillStyle = ink;
      g.fillRect(0, 0, 512, 512);
      // Keep the seam on the left side, well away from the logotype.
      for (const center of [128, 384]) {
        g.save();
        g.translate(center, 0);
        paint();
        g.restore();
      }
      g.translate(384, name === 'ORBIT' ? 185 : 283);
      if (name === 'ORBIT') g.scale(0.87, 0.81);
      for (const [r, color] of [
        [86, '#ffd669'],
        [81, '#101935'],
        [75, '#f6bb55'],
        [72, '#101935'],
      ]) {
        g.fillStyle = color;
        g.beginPath();
        g.arc(0, 0, r, 0, TAU);
        g.fill();
      }
      g.fillStyle = '#ffe5a3';
      lettering(g, 'DESERT BLOOM', 0, -31, 12, 96);
      for (const x of [-24, 0, 24]) star(g, x, 36, x ? 7 : 12, 4, 0.28);
      g.fillStyle = '#fff1c7';
      lettering(g, name, 0, 1, 36, 133);
      g.restore();
    }
    panel(0, 0, '#d00916', 'COMET', () => {
      // Checkerboard waist, ivory flash and the tail of a shooting star.
      for (let i = -8; i < 8; i++) {
        for (let j = 0; j < 2; j++) {
          g.fillStyle = (i + j) % 2 ? '#fff0bc' : '#221629';
          g.fillRect(i * 16, 386 + j * 17, 16, 17);
        }
      }
      g.fillStyle = '#ffc643';
      for (const y of [382, 421]) g.fillRect(-128, y, 256, 3);
      g.beginPath();
      g.moveTo(-99, 317);
      g.quadraticCurveTo(-52, 236, 48, 207);
      g.quadraticCurveTo(-48, 252, -99, 317);
      g.fill();
      g.fillStyle = '#ffdf50';
      star(g, 46, 204, 23, 5);
      g.fillStyle = '#fff1c8';
      g.beginPath();
      for (const [x, y] of [
        [-91, 328],
        [81, 240],
        [19, 305],
        [52, 302],
        [-65, 383],
        [-8, 322],
      ])
        g.lineTo(x, y);
      g.fill();
    });
    panel(512, 0, '#1ab8aa', 'ORBIT', () => {
      g.fillStyle = '#006674';
      g.fillRect(-128, 0, 256, 116);
      g.fillRect(-128, 433, 256, 79);
      g.fillStyle = '#ffda80';
      for (const y of [110, 118, 429]) g.fillRect(-128, y, 256, 4);
      g.fillStyle = '#fff3cb';
      for (const [x, y, r] of [
        [-53, 158, 16],
        [-67, 245, 9],
        [-29, 325, 18],
        [40, 354, 9],
        [65, 139, 8],
        [54, 299, 13],
      ]) {
        star(g, x, y, r, 4, 0.25);
      }
    });
    panel(0, 512, '#680f96', 'NOVA', () => {
      // Two continuous helixes wind around Nova's pinched waist.
      g.rotate(-0.54);
      for (let i = -2; i <= 4; i++) {
        const y = i * 256 * Math.sin(0.54);
        g.fillStyle = '#ff3989';
        g.fillRect(-550, y, 1100, 48);
        g.fillStyle = '#ffe4ab';
        g.fillRect(-550, y, 1100, 23);
      }
      g.rotate(0.54);
      g.fillStyle = '#ffebad';
      for (const [x, y, r] of [
        [-52, 210, 16],
        [67, 234, 8],
        [-45, 371, 10],
        [39, 416, 14],
      ])
        star(g, x, y, r, 4, 0.27);
    });
    // Tall hotel-sign typography on the reverse of the central spire.
    g.fillStyle = '#102870';
    g.fillRect(650, 512, 236, 512);
    g.fillStyle = '#ffcf60';
    for (const x of [707, 829]) g.fillRect(x, 581, 3, 391);
    star(g, 768, 619, 27, 8, 0.36);
    g.fillStyle = '#fff1c7';
    [...'CROWN'].forEach((letter, i) => lettering(g, letter, 768, 686 + i * 55, 48, 60));
    g.fillStyle = '#ffcf60';
    star(g, 768, 954, 14, 4, 0.28);
  });
}

// The shelf, title crate, hand and replacement items all use this same
// finish. The two vertex channels store metalness and the color floor.
// The actual lights still illuminate the pieces during a burst.
function enamel() {
  const mat = new THREE.MeshStandardMaterial({
    name: 'Tin toys',
    vertexColors: true,
    map: lithography(),
    roughness: 0.29,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec2 finish; varying vec2 vFinish;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFinish = finish;');
    shader.fragmentShader =
      'varying vec2 vFinish;\n' +
      shader.fragmentShader
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x;')
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
        // Broad sky, bright horizon and two long highlights reflected
        // in rolled trim. No reflection camera or extra scene lights.
        vec3 r = reflect(-normalize(vViewPosition), normal);
        float rim = 1.0 - max(0.0, dot(normal, normalize(vViewPosition)));
        float key = abs(r.x + 0.67 - r.y * 0.2);
        float strip = abs(r.x - 0.87 + r.y * 0.31);
        float bars = 1.0 - smoothstep(0.0, 0.11, key);
        bars += 0.52 * (1.0 - smoothstep(0.0, 0.065, strip));
        float sky = 0.055 + 0.4 * smoothstep(0.18, 0.68, r.y);
        float horizon = 1.0 - smoothstep(0.0, 0.145, abs(r.y + 0.34));
        float warm = 1.0 - smoothstep(0.0, 0.31, abs(r.y + 0.65));
        float bulb = max(0.0, 1.0 - 12.0 * length(r.xy - vec2(-0.48,0.62)));
        float metal = vFinish.x;
        vec3 tint = diffuseColor.rgb;
        // Thin reflections at grazing angles and a cooler edge on enamel.
        vec3 edge = rim * rim * vec3(0.32,0.44,0.68);
        vec3 mirror = sky + vec3(1.0,0.76,0.52) * (1.87*horizon + 0.55*warm);
        float gloss = bars * (0.3 + 0.7*smoothstep(-0.68, 0.25, r.y)) + 4.0*bulb;
        outgoingLight = totalDiffuse * 0.62 + totalSpecular + tint * vFinish.y;
        outgoingLight += edge + gloss * (0.12 + 0.32 * rim + tint * 0.25);
        outgoingLight += metal * tint * (mirror + 2.7 * gloss);
        #include <opaque_fragment>
      `
        );
  };
  return mat;
}

const steel = [chrome, 0.94, 0.015],
  brass = [gold, 0.89, 0.068];
const paint = (color, glow = 0.24) => [color, 0.12, glow];
const ink = paint(0xffffff, 0.245);
const models = new Map();
let material;

function build(type) {
  const parts = [];
  // Bake all transforms into one indexed mesh. Trim, jewels and lights
  // sample a white swatch beside the printed designs.
  function part(geo, [hex, metal, light], printed = false) {
    const { position, uv } = geo.attributes;
    const color = new THREE.Color(hex);
    const rgb = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    const finish = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
    for (let i = 0; i < position.count; i++) {
      rgb.setXYZ(i, color.r, color.g, color.b);
      finish.setXY(i, metal, light);
      if (!printed) uv.setXY(i, 0.945, 0.25);
    }
    geo.setAttribute('color', rgb);
    geo.setAttribute('finish', finish);
    if (!geo.index) geo.setIndex(Array.from({ length: position.count }, (_, i) => i));
    parts.push(geo);
  }
  function lathe(profile, finish, tile, segments = 22) {
    const geo = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      segments,
      Math.PI * 1.5
    );
    if (tile) {
      const { uv, position } = geo.attributes;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, tile[0] + 0.003 + 0.494 * uv.getX(i), tile[1] + 0.003 + (0.494 * position.getY(i)) / 6.5);
      }
    }
    part(geo, finish, !!tile);
  }
  function gem(x, y, z, r, finish, depth = r, slices = 10) {
    part(new THREE.SphereGeometry(1, slices, 6).scale(r, r, depth).translate(x, y, z), finish);
  }
  function rim(r, y, width, finish) {
    lathe(
      [
        [r - width, y - width],
        [r, y - width * 0.65],
        [r, y + width * 0.65],
        [r - width, y + width],
      ],
      finish
    );
  }
  // Raised enamel plates with contrasting rolled edges. Mirror the
  // outline before extrusion, preserving winding on both wings.
  function plate(outline, z, thickness, color, edge, bevel, side = 1) {
    const face = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(side * x, y)));
    const geo = new THREE.ExtrudeGeometry(face, {
      depth: thickness,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 1,
    }).translate(0, 0, z - thickness / 2);
    // ExtrudeGeometry puts the two caps first, then the rim.
    const cap = geo.groups[0].count;
    geo.clearGroups();
    part(geo, edge);
    // A shallow, convex stamped face. Interpolate the press normals
    // across the cap instead of tessellating the entire panel.
    geo.computeBoundingBox();
    const center = geo.boundingBox.getCenter(new THREE.Vector3());
    const extent = geo.boundingBox.getSize(new THREE.Vector3());
    const rgb = new THREE.Color(color);
    const { position, normal, finish } = geo.attributes;
    const brassFace = color === gold;
    for (let i = 0; i < cap; ++i) {
      const x = (2 * (position.getX(i) - center.x)) / extent.x;
      const y = (2 * (position.getY(i) - center.y)) / extent.y;
      const shade = 0.72 + 0.24 * y - 0.16 * x;
      geo.attributes.color.setXYZ(i, rgb.r * shade, rgb.g * shade, rgb.b * shade);
      finish.setXY(i, brassFace ? 0.84 : 0.17, brassFace ? 0.226 : 0.29);
      normal.setXYZ(i, x * 0.48, y * 0.32, normal.getZ(i));
    }
    return geo;
  }
  const sides = [-1, 1];
  const base = (radius) =>
    lathe(
      [
        [0, 0],
        [radius, 0],
        [radius, 0.13],
        [radius - 0.05, 0.2],
      ],
      brass,
      null,
      16
    );

  if (type === 'rocketSmall') {
    // Comet. A 1950s racer with wraparound chrome speed lines.
    base(0.85);
    lathe(
      [
        [0.83, 0.1],
        [1.01, 0.45],
        [1.17, 1.46],
        [1.22, 2.52],
        [1.18, 3.44],
        [1.05, 4.49],
        [0.91, 5.25],
      ],
      ink,
      [0, 0.5]
    );
    lathe(
      [
        [0.94, 5.21],
        [0.85, 5.53],
        [0.67, 5.86],
        [0.4, 6.22],
        [0.14, 6.46],
        [0, 6.51],
      ],
      paint(cream)
    );
    rim(0.995, 5.24, 0.094, steel);
    for (let i = 0; i < 3; i++) {
      const y = 4.77 - i * 0.37;
      const curve = [];
      for (let j = 0; j <= 9; ++j) {
        const a = -2.48 + ((2.9 - i * 0.32) * j) / 9;
        const r = 1.018 + 0.053 * i - (j === 0 || j === 9 ? 0.092 : 0);
        curve.push(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r));
      }
      part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), 10, 0.073, 5), steel);
    }
    for (const sign of sides) {
      plate(
        [
          [0.79, 1.88],
          [1.19, 1.59],
          [1.53, 1.1],
          [1.68, 0.65],
          [1.66, 0.13],
          [1.56, -0.26],
          [1.31, 0.09],
          [0.97, 0.29],
          [0.65, 0.32],
        ],
        0,
        0.18,
        red,
        steel,
        0.072,
        sign
      );
    }
  } else if (type === 'rocketMed') {
    // Orbit. A tilted free-standing hoop with a small satellite on it.
    base(0.74);
    lathe(
      [
        [0.7, 0.1],
        [0.98, 0.68],
        [1.2, 1.72],
        [1.31, 2.89],
        [1.28, 3.68],
        [1.1, 4.56],
        [0.83, 5.23],
        [0.63, 5.62],
      ],
      ink,
      [0.5, 0.5]
    );
    lathe(
      [
        [0.68, 5.58],
        [0.44, 5.88],
        [0.12, 5.99],
        [0.09, 6.23],
      ],
      paint(cream),
      null,
      16
    );
    rim(0.71, 5.59, 0.059, steel);
    gem(0, 6.31, 0, 0.19, brass);
    part(new THREE.TorusGeometry(0.57, 0.114, 8, 22).rotateX(-0.33).translate(0, 4.02, 1.255), steel);
    part(
      new THREE.CylinderGeometry(0.59, 0.59, 0.24, 20, 1, true).rotateX(1.24).translate(0, 3.98, 1.134),
      brass
    );
    part(
      new THREE.SphereGeometry(1, 16, 10).scale(0.51, 0.51, 0.253).rotateX(-0.33).translate(0, 4.02, 1.252),
      paint(0xff9300, 0.66)
    );
    const ring = new THREE.TorusGeometry(1.96, 0.085, 6, 36);
    ring.rotateX(1.36).rotateZ(0.34).translate(0, 2.76, 0);
    part(ring, brass);
    const moon = new THREE.Vector3().fromBufferAttribute(ring.attributes.position, 5);
    gem(moon.x, moon.y, moon.z, 0.25, paint(red));
    for (const sign of sides) {
      plate(
        [
          [0.86, 1.68],
          [1.04, 1.92],
          [1.27, 1.61],
          [1.46, 1.14],
          [1.55, 0.58],
          [1.53, -0.16],
          [1.24, 0.19],
          [0.94, 0.32],
          [0.69, 0.33],
        ],
        0,
        0.15,
        teal,
        brass,
        0.052,
        sign
      );
      gem(sign * 1.53, -0.21, 0, 0.163, steel);
    }
  } else if (type === 'rocketGrand') {
    // Crown. Three nested blue arches, fluted gold wings and a faceted
    // sunburst with a cabochon at its center.
    base(0.87);
    const arch = (w, h, d, color) =>
      plate(
        [
          [-w, 0.18],
          [-w, h - 0.29],
          [-w * 0.91, h - 0.1],
          [-w * 0.63, h],
          [0, h + 0.05],
          [w * 0.63, h],
          [w * 0.91, h - 0.1],
          [w, h - 0.29],
          [w, 0.18],
        ],
        0,
        d,
        color,
        brass,
        0.067
      );
    arch(1.02, 3.89, 0.68, 0x122566);
    arch(0.79, 4.83, 1, blue);
    const tower = arch(0.49, 5.61, 1.27, 0x173eaa);
    const { position, normal, color, uv } = tower.attributes;
    for (let i = 0; i < position.count; ++i) {
      if (normal.getZ(i) > -0.99 || position.getZ(i) > -0.69) continue;
      uv.setXY(i, 0.75 - position.getX(i) * 0.142, position.getY(i) / 12);
      color.setXYZ(i, 1, 1, 1);
    }
    lathe(
      [
        [0.32, 5.6],
        [0.29, 5.82],
        [0.18, 5.88],
        [0.047, 6.48],
        [0, 6.53],
      ],
      brass,
      null,
      14
    );
    for (const sign of sides) {
      plate(
        [
          [0.98, 0.1],
          [0.98, 2.06],
          [1.22, 1.83],
          [1.22, 1.21],
          [1.43, 1.02],
          [1.43, 0.68],
          [1.57, 0.55],
          [1.57, -0.05],
        ],
        0,
        0.27,
        blue,
        brass,
        0.055,
        sign
      );
      plate(
        [
          [0.64, 0.19],
          [0.64, 2.55],
          [0.74, 2.67],
          [0.92, 2.74],
          [1, 2.66],
          [1, 0.19],
        ],
        0,
        1.12,
        0x112454,
        brass,
        0.05,
        sign
      );
    }
    for (const x of [-0.19, 0, 0.19]) {
      part(new THREE.CylinderGeometry(0.069, 0.069, 2.57, 7, 1, true).translate(x, 1.44, 0.73), brass);
    }
    for (let i = -3; i <= 3; i++) {
      const angle = i * 0.35;
      const h = 1.65 - Math.abs(i) * 0.18;
      const blade = [
        [-0.075, 0.11],
        [-0.2, h - 0.055],
        [0, h],
        [0.2, h - 0.055],
        [0.075, 0.11],
      ];
      plate(
        blade.map(([x, y]) => [
          x * Math.cos(angle) + y * Math.sin(angle),
          2.7 + y * Math.cos(angle) - x * Math.sin(angle),
        ]),
        0.759 - 0.026 * Math.abs(i),
        0.094,
        gold,
        brass,
        0.038
      );
    }
    part(new THREE.TorusGeometry(0.325, 0.065, 5, 16).translate(0, 2.73, 0.92), brass);
    gem(0, 2.73, 0.93, 0.308, paint(0xa30012, 0.24), 0.24, 16);
  } else {
    // Nova. The marquee chaser lights are tiny solid bulbs. None are
    // scene lights, even in the player's hand.
    lathe(
      [
        [0, 0.06],
        [1.12, 0.06],
        [1.15, 0.22],
        [0.98, 1.38],
        [0.9, 2.5],
        [0.93, 3.51],
        [1.07, 4.56],
        [1.14, 4.83],
      ],
      ink,
      [0, 0]
    );
    lathe(
      [
        [1.15, 4.84],
        [1.05, 5.08],
        [0.13, 6.07],
        [0.1, 6.24],
      ],
      paint(pink)
    );
    gem(0, 6.25, 0, 0.232, brass);
    for (const y of [0.16, 4.83]) {
      rim(1.22, y, 0.123, brass);
      for (let i = 0; i < 20; i++) {
        const a = (TAU * i) / 20;
        part(
          new THREE.IcosahedronGeometry(0.083).translate(1.226 * Math.sin(a), y, 1.226 * Math.cos(a)),
          [0xffbd4d, 0, 5.6]
        );
      }
    }
    for (const sign of sides) {
      plate(
        [
          [0.86, 0.4],
          [0.86, 1.99],
          [1.54, 0.98],
          [1.69, -0.24],
          [1.16, 0.29],
        ],
        0,
        0.2,
        pink,
        paint(0xd30959),
        0.063,
        sign
      );
    }
    const badge = Array.from({ length: 16 }, (_, i) => {
      const r = i % 2 ? 0.315 : i % 4 ? 0.925 : 1.18;
      return [Math.sin((i * TAU) / 16) * r, Math.cos((i * TAU) / 16) * r * 1.18];
    });
    plate(
      badge.map(([x, y]) => [x, 2.55 + y]),
      0.925,
      0.19,
      cream,
      brass,
      0.046
    );
    plate(
      badge.map(([x, y]) => [x * 0.69, 2.55 + y * 0.69]),
      1.078,
      0.035,
      pink,
      brass,
      0.026
    );
    gem(0, 2.55, 1.122, 0.121, [0xff5cb1, 0, 4.2], 0.085);
  }
  // Rolled brass collar at the join with the existing wood stem.
  lathe(
    [
      [0.17, -0.46],
      [0.3, -0.46],
      [0.3, -0.39],
      [0.24, -0.34],
      [0.24, -0.16],
      [0.42, -0.075],
      [0.42, 0.04],
    ],
    brass,
    null,
    12
  );
  const geometry = mergeGeometries(parts);
  geometry.computeBoundingBox();
  return geometry;
}

export function tinToy(type, spec) {
  if (!models.has(type)) models.set(type, build(type));
  material ??= enamel();
  const toy = new THREE.Mesh(models.get(type), material);
  toy.name = 'Desert Bloom • ' + type;
  const height = { rocketSmall: 0.391, rocketMed: 0.442, rocketGrand: 0.591, rocketLarge: 0.505 }[type];
  toy.scale.setScalar(height / 6.5);
  toy.position.y = spec.stickLen - spec.bodyLen - 0.026;
  return toy;
}
