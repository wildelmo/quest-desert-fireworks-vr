// A thin sheet of water on the salt pan. The same world-space light sources
// that illuminate the smoke glint on the wavelets. No mirror camera or
// screen-space lookup: each eye samples the surface from its own position.
import * as THREE from 'three';
import { mulberry32, smoothstep } from './utils.js';
import { ARCH, clearArch } from './echo-shore.js';

export const LAKE_Y = 0.055;
// Inside the shader's ragged edge. Keep skippers off shore and out of stone.
export function onLake(x, z) {
  return Math.hypot((x - 4) / 76, (z + 45) / 39) < 0.957 &&
    x > z + 5.5 - 14 * smoothstep(6, 17, -z) + 1.6 && clearArch(x,z);
}

export function createPlaya(scene, pool, shore) {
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
    uniforms: { uTime, uLights, uTints, uNoise: { value: noise },
      uShore: { value: shore.map }, uWash: shore.wash,
      uArch: { value: new THREE.Vector4(ARCH.x, ARCH.z, Math.sin(ARCH.yaw), Math.cos(ARCH.yaw)) },
      uVisitors: { value: Array.from({length:3},()=>new THREE.Vector4(0,0,0,0)) },
      uSignal: { value:new THREE.Color() },
      uEngine: { value: new THREE.Vector4() }, uEngineTint: { value: new THREE.Color() } },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main(){
        vPos = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      uniform sampler2D uNoise, uShore;
      uniform vec3 uWash;
      uniform vec4 uArch;
      uniform vec4 uLights[8];
      uniform vec3 uTints[8];
      uniform float uTime;
      uniform vec4 uEngine;
      uniform vec4 uVisitors[3];
      uniform vec3 uSignal;
      uniform vec3 uEngineTint;

      void main(){
        vec2 p = vPos.xz;
        float shore = length((p - vec2(4.,-45.)) / vec2(76., 39.));
        // Leave dry ground at the west end of the shore.
        float track = p.y + 5.5 - 14. * smoothstep(6.,17.,-p.y);
        shore = max(shore, 1. - (p.x - track) * 0.05);
        shore += 0.018 * sin(p.x * 0.41) + 0.012 * sin(dot(p, vec2(0.71,0.4)))
               + 0.018 * texture2D(uNoise, p * 0.003).x;
        if (shore >= 1.) discard;
        vec3 eye = normalize(cameraPosition - vPos);
        vec2 uv = p * vec2(0.025, 0.148);
        vec3 a = texture2D(uNoise, uv + uTime * vec2(0.001,0.011)).rgb;
        vec3 b = texture2D(uNoise, uv * vec2(0.43,0.27) - uTime * vec2(0.001,0.003)).rgb;
        vec3 c = texture2D(uNoise, uv * 0.067 + vec2(0.001,0.) * uTime).rgb;
        vec3 wave = (a * 0.44 + b * 0.38 + c * 0.18) - 0.5;
        vec3 reflected = reflect(-eye, normalize(vec3(wave.x * 0.31, 1., wave.y * 0.76)));
        vec3 col = mix(vec3(0.009,0.014,0.035), vec3(0.088,0.073,0.126),
                       exp(-abs(reflected.y) * 8.)) + wave.z * 0.052;
        // Intersect the reflected ray with the arch plane. Both eyes and
        // moving viewpoints sample the same prelit stone, no mirror render.
        vec2 n = uArch.zw;
        float depth = dot(p-uArch.xy, n);
        float along = -dot(reflected.xz,n);
        float t = depth / (sign(along)*max(.01, abs(along)) + .0001);
        vec2 hit = p - uArch.xy + reflected.xz*t;
        vec2 pixel = vec2(422.,623.) + vec2(dot(hit,vec2(n.y,-n.x)), -reflected.y*t) / ${ARCH.scale};
        // Match the flared western foot in the mirrored silhouette.
        float apron = 385. * pow(smoothstep(35.,675.,pixel.y),2.) + 88.*smoothstep(545.,623.,pixel.y);
        pixel.x += apron * clamp((305.-pixel.x)/(290.+apron),0.,1.);
        vec4 rock = texture2D(uShore,vec2(pixel.x/2172.,1.-pixel.y/724.));
        float mask = smoothstep(0.,3.,t)*step(15.,pixel.x)*step(pixel.x,834.)*step(0.,pixel.y)*step(pixel.y,624.);
        col = mix(col,vec3(.016,.028,.068)+wave.z*.082+(vec3(.25,.25,.34)+.45*uWash)*rock.rgb,rock.a*.84*mask);
        float moon = reflected.x - .72 * reflected.z;
        col += vec3(.51,.56,.64) * exp2(-moon*moon*315.) * max(0.,wave.y+.09)*step(reflected.z,0.);
        for (int i = 0; i < 8; ++i) {
          if (uLights[i].w <= 0.) continue;
          vec3 l = uLights[i].xyz - vPos;
          vec3 dir = normalize(l);
          // A spreading shell is an extended source. Its reflection breaks
          // into long columns and short, bright slivers facing the eye.
          float az = length(normalize(dir.xz) - normalize(reflected.xz));
          float dy = dir.y - reflected.y;
          float stripe = exp2(-az*az*24.) * 0.13 + exp2(-az*az*260.);
          float glint = exp2(-dy*dy*2.1) * pow(max(0., 0.61 + wave.y*2.8), 4.);
          float energy = min(1.05, uLights[i].w / (380. + dot(l,l) * 0.055));
          col += uTints[i] * energy * stripe * (0.12 + glint * 2.25);
        }
        // The three lights share the same coordinates as their billboards.
        if (uVisitors[0].w > 0.) {
          for(int i=0; i<3; ++i) {
            vec3 dir = normalize(uVisitors[i].xyz - vPos);
            float az = length(normalize(dir.xz) - normalize(reflected.xz));
            float dy = dir.y - reflected.y;
            float shimmer = max(0.,wave.y*5.+.18);
            col += uSignal * uVisitors[i].w * exp2(-az*az*3200.-dy*dy*14.) * (.042 + shimmer*shimmer*.93);
          }
        }
        // Reflections of the hangar bays and tower lamps on the east bank.
        if (reflected.x > .5) {
          float bank = p.y + (149. - p.x) * reflected.z / reflected.x + 9.;
          float lights = max(0., 1. - abs(bank + 16.) / 64.);
          float stripe = pow(max(0., cos(bank * .24)), 6.);
          col += vec3(1.,.44,.15) * lights * (.042 + stripe * max(.0,.34+wave.y*2.));
        }
        if (uEngine.w > 0.) {
          vec3 dir = normalize(uEngine.xyz - vPos);
          float az = length(normalize(dir.xz) - normalize(reflected.xz));
          float dy = dir.y - reflected.y;
          float glint = exp2(-dy*dy*3.) * pow(max(0., 0.61 + wave.y*2.4), 3.);
          col += uEngineTint * min(uEngine.w, 2.) * (0.07 + 0.2 * exp2(-az*az*9.) + (0.25 + 1.5*glint) * exp2(-az*az*130.));
        }
        col += vec3(0.15,0.1,0.08) * smoothstep(0.976,1.,shore) * b.x;
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(160, 84), material);
  water.name = 'Salt lake';
  water.rotation.x = -Math.PI / 2;
  water.position.set(4, LAKE_Y, -45);
  scene.add(water);
  return material.uniforms;
}
