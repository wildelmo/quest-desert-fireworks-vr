// A thin sheet of water on the salt pan. The same world-space light sources
// that illuminate the smoke glint on the wavelets. No mirror camera or
// screen-space lookup: each eye samples the surface from its own position.
import * as THREE from 'three';
import { mulberry32 } from './utils.js';

export function createPlaya(scene, pool) {
  const rng = mulberry32(615);
  const noise = new THREE.DataTexture(
    Uint8Array.from({ length: 256 * 256 * 4 }, () => Math.floor(rng() * 256)),
    256,
    256
  );
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipMapLinearFilter;
  noise.generateMipmaps = true;
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.needsUpdate = true;
  const { uTime, uLights, uTints } = pool.uniforms;
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime, uLights, uTints, uNoise: { value: noise } },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main(){
        vPos = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      uniform sampler2D uNoise;
      uniform vec4 uLights[8];
      uniform vec3 uTints[8];
      uniform float uTime;

      void main(){
        vec2 p = vPos.xz;
        float shore = length((p - vec2(4.,-45.)) / vec2(76., 39.));
        // Leave dry ground along the old service track to the fire-wheel.
        float track = p.y + 5.5 + 10. * smoothstep(9.,30.,-p.y);
        shore = max(shore, 1. - (p.x - track) * 0.05);
        shore += 0.018 * sin(p.x * 0.41) + 0.012 * sin(dot(p, vec2(0.71,0.4)))
               + 0.018 * texture2D(uNoise, p * 0.003).x;
        if (shore >= 1.) discard;
        vec3 eye = normalize(cameraPosition - vPos);
        vec2 uv = p * vec2(0.009, 0.048);
        vec3 a = texture2D(uNoise, uv + uTime * vec2(0.001,0.011)).rgb;
        vec3 b = texture2D(uNoise, uv * vec2(0.43,0.27) - uTime * vec2(0.001,0.003)).rgb;
        vec3 c = texture2D(uNoise, uv * 0.067 + vec2(0.001,0.) * uTime).rgb;
        vec3 wave = (a * 0.44 + b * 0.38 + c * 0.18) - 0.5;
        vec3 reflected = reflect(-eye, normalize(vec3(wave.x * 0.14, 1., wave.y * 0.46)));
        vec3 col = mix(vec3(0.025,0.035,0.082), vec3(0.22,0.15,0.25),
                       exp(-abs(reflected.y) * 8.)) + wave.z * 0.09;
        for (int i = 0; i < 8; ++i) {
          if (uLights[i].w <= 0.) continue;
          vec3 l = uLights[i].xyz - vPos;
          vec3 dir = normalize(l);
          // A spreading shell is an extended source. Its reflection breaks
          // into long columns and short, bright slivers facing the eye.
          float az = length(normalize(dir.xz) - normalize(reflected.xz));
          float dy = dir.y - reflected.y;
          float stripe = exp2(-az*az*24.) * 0.15 + exp2(-az*az*440.);
          float glint = exp2(-dy*dy*2.5) * pow(max(0., 0.61 + wave.y*2.4), 4.);
          float energy = min(1.25, uLights[i].w / (380. + dot(l,l) * 0.055));
          col += uTints[i] * energy * stripe * (0.16 + glint * 2.6);
        }
        col += vec3(0.15,0.1,0.08) * smoothstep(0.976,1.,shore) * b.x;
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(160, 84), material);
  water.name = 'Salt lake';
  water.rotation.x = -Math.PI / 2;
  water.position.set(4, 0.055, -45);
  scene.add(water);
}
