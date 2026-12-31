// Sandstone towers, a ragged line of distant camp lights, and saguaros.
// All the stone shares one vertex-colored mesh, including the talus fans.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32, fbm2 } from './utils.js';
import { terrainHeight } from './terrain.js';

export function buildShore(scene, obstacles) {
  const random = mulberry32(3440);
  const stone = [],
    colors = [],
    c = new THREE.Color();
  function butte(x, z, radius, height, hue) {
    obstacles.push({ x, z, radius: 2.8 * radius });
    const n = 28,
      prev = [];
    const profile = [
      [-16, 3.3],
      [1, 2.8],
      [0.18 * height, 1.38],
      [0.31 * height, 1.14],
      [0.37 * height, 1],
      [0.76 * height, 0.91],
      [0.88 * height, 0.86],
      [0.94 * height, 0.89],
      [height, 0.82],
    ];
    const ribs = Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n;
      return [Math.cos(a), Math.sin(a), 0.87 + random() * 0.14 + 0.15 * Math.sin(5 * a), random()];
    });
    for (const [y, r] of profile) {
      const ring = ribs.map(([dx, dz, rib, t]) => [
        x + dx * radius * rib * r,
        y + height * (0.038 * t + random() * 0.014) +
          (y <= 1 ? terrainHeight(x + dx * radius * rib * r, z + dz * radius * rib * r * 0.73) - 3 : 0),
        z + dz * radius * rib * r * 0.73,
      ]);
      if (prev.length) {
        for (let i = 0; i < n; ++i) {
          const j = (i + 1) % n;
          stone.push(...ring[i], ...prev[j], ...prev[i], ...ring[i], ...ring[j], ...prev[j]);
          c.set(hue).multiplyScalar((0.55 + random() * 0.48) * (y > height * 0.8 ? 1.3 : 1));
          for (let k = 0; k < 6; k++) colors.push(c.r, c.g, c.b);
        }
      }
      prev.splice(0, n, ...ring);
    }
    for (let i = 0; i < n; i++) {
      stone.push(...prev[i], x, height * 1.03, z, ...prev[(i + 1) % n]);
      for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
    }
  }
  for (const [x, z, r, h] of [
    [-183, -48, 19, 37],
    [-205, -86, 11, 19],
    [226, -130, 19, 32],
    [232, -97, 16, 24],
  ])
    butte(x, z, r, h, 0x673531);
  const rock = new THREE.BufferGeometry();
  rock.setAttribute('position', new THREE.Float32BufferAttribute(stone, 3));
  rock.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  rock.computeVertexNormals();
  const cliffs = new THREE.Mesh(
    rock,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x1a1623,
      roughness: 1,
      side: THREE.DoubleSide,
    })
  );
  cliffs.name = 'Red sandstone';
  scene.add(cliffs);

  const points = [],
    tints = [];
  for (let i = 0; i < 280; i++) {
    const x = random() * 192 - 96;
    const f = fbm2(x * 0.065, 1);
    if (f < 0.02) continue;
    const z = -91 - random() * 13;
    points.push(x, terrainHeight(x, z) + 0.55 + random() * 1.7, z);
    tints.push(1, 0.38 + random() * 0.42, 0.14 + random() * 0.32);
  }
  const lights = new THREE.BufferGeometry();
  lights.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  lights.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
  scene.add(
    new THREE.Points(
      lights,
      new THREE.ShaderMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec3 vColor; void main() {
      vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      gl_PointSize = clamp(680. / gl_Position.w, 3., 16.);
    }`,
        fragmentShader: `varying vec3 vColor; void main() {
      vec2 p = gl_PointCoord - 0.5;
      gl_FragColor = vec4(vColor, exp(-100.*dot(p,p)) + 0.19*exp(-14.*dot(p,p)));
    }`,
      })
    )
  );

  const parts = [];
  function cactus(x, z, h, rotation) {
    obstacles.push({ x, z, radius: 0.36 + 0.18 * h });
    const base = terrainHeight(x, z) - 0.08;
    const branch = (coords, r) => {
      const path = new THREE.CatmullRomCurve3(
        coords.map(
          ([u, v]) =>
            new THREE.Vector3(x + u * h * Math.cos(rotation), base + v * h, z + u * h * Math.sin(rotation))
        )
      );
      const stem = new THREE.TubeGeometry(path, 9, h * r, 8, false);
      const p = path.getPoint(1);
      const cap = new THREE.SphereGeometry(h * r, 8, 5).translate(p.x, p.y, p.z);
      parts.push(stem, cap);
    };
    const l = 0.52 + random() * 0.19,
      r = 0.28 + random() * 0.12;
    branch(
      [
        [0, 0],
        [0.004, 0.5],
        [0, 1],
      ],
      0.047
    );
    branch(
      [
        [0, l],
        [-0.1, l],
        [-0.15, l + 0.045],
        [-0.16, l + 0.24],
      ],
      0.032
    );
    branch(
      [
        [0, r],
        [0.13, r],
        [0.18, r + 0.06],
        [0.18, r + 0.35],
      ],
      0.036
    );
  }
  for (const [x, z, h, angle] of [
    [-8.7, -3.6, 3.6, 0.33],
    [-7.8, -4.1, 1.6, 0.6],
    [11, -5, 3.1, 0.2],
    [13, -5, 1.65, -0.6],
    [18, -6, 3.4, -0.3],
    [-12, -4, 4.2, 1.1],
    [-8, 4, 2.8, 0.5],
    [9, 6, 3.2, 0.3],
  ]) {
    cactus(x, z, h, angle);
  }
  const plants = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({
      color: 0x333627,
      roughness: 0.91,
      flatShading: true,
    })
  );
  plants.name = 'Saguaro grove';
  plants.castShadow = true;
  scene.add(plants);
}
