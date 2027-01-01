// Quest teleport. All directions here are world-space yaw, with zero facing -Z.
// The same quadratic is used for the terrain intersection and the visible arc.
import * as THREE from 'three';
import { TERRAIN_SIZE, terrainHeight, terrainNormal } from './terrain.js';
import { clearArch, traceArch } from './echo-shore.js';
import { clamp } from './utils.js';

const UP = new THREE.Vector3(0, 1, 0);
const lastSample = new THREE.Vector3(),
  v = new THREE.Vector3(),
  viewer = new THREE.Vector3(),
  normal = new THREE.Vector3(),
  axis = new THREE.Vector3();
const q = new THREE.Quaternion();
const SPEED = 14.5,
  FALL = 7.25;
const bearing = (d) => Math.atan2(-d.x, -d.z);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function traceArc(origin, direction, target) {
  if (direction.y > 0.72 || direction.y < -0.98) return 0;
  function above(t) {
    target.copy(origin).addScaledVector(direction, SPEED * t);
    target.y -= FALL * t * t;
    return target.y - terrainHeight(target.x, target.z);
  }
  let low = 0;
  if (above(low) <= 0) return 0;
  for (let step = 1; step <= 60; step++) {
    let high = step * 0.05;
    lastSample.copy(target);
    const height = above(high);
    if (traceArch(lastSample, target)) return 0;
    if (height <= 0) {
      for (let i = 0; i < 10; i++) {
        const mid = (low + high) * 0.5;
        if (above(mid) > 0) low = mid;
        else high = mid;
      }
      above(high);
      target.y = terrainHeight(target.x, target.z);
      return high;
    }
    low = high;
  }
  return 0;
}

// Roll about the target ray is independent of the aim's pitch and compass
// bearing. Start from the user's natural grip and allow a half-turn either way.
export function rayRoll(rotation) {
  const x = v.set(1, 0, 0).applyQuaternion(rotation).y;
  const y = v.set(0, 1, 0).applyQuaternion(rotation).y;
  return Math.atan2(x, y);
}

export function steer(roll, stick) {
  const twist = angle(roll);
  const wrist = Math.sign(twist) * clamp((Math.abs(twist) - 0.095) / 1.38, 0, 1) * Math.PI;
  const heading = Math.atan2(-stick.x, -stick.y);
  const thumb = Math.sign(heading) * clamp((Math.abs(heading) - 0.24) / (Math.PI / 2 - 0.24), 0, 1);
  return wrist + (Math.abs(heading) < Math.PI / 2 ? (thumb * Math.PI) / 2 : heading);
}

export function canLand(ix, target) {
  const { x, z } = target,
    { world } = ix;
  if (Math.max(Math.abs(x), Math.abs(z)) > TERRAIN_SIZE / 2 - 1) return false;
  if (!clearArch(x, z) || terrainNormal(x, z, normal).y < 0.87) return false;
  for (const block of world.landingObstacles) {
    if ((x - block.x) ** 2 + (z - block.z) ** 2 < block.radius ** 2) return false;
  }
  world.stand.rack.worldToLocal(v.copy(target));
  if (Math.abs(v.x) < 1.46 && Math.abs(v.z - 0.06) < 0.77) return false;
  for (const item of ix.fireworks.items) {
    if (item.state === 'planted' && target.distanceToSquared(item.root.position) < 0.16) return false;
  }
  return true;
}

function viewerHeading(pose, rig) {
  q.copy(pose.orientation);
  if (rig) q.premultiply(rig.quaternion);
  v.set(0, 0, -1).applyQuaternion(q);
  if (Math.abs(v.y) < 0.998) return bearing(v);
  // Looking straight up at a burst? Project the headset's right axis.
  v.set(1, 0, 0).applyQuaternion(q);
  return Math.atan2(-v.z, v.x);
}

// Use the physical viewer pose. Three's combined stereo culling camera is
// behind the eyes. In room scale the head may be metres from the rig origin.
export function landRig(player, pose, target, yaw, floorOffset) {
  const localYaw = viewerHeading(pose, null);
  player.rotation.set(0, yaw - localYaw, 0);
  const offset = v.copy(pose.position).applyQuaternion(player.quaternion);
  player.position.set(target.x - offset.x, target.y + floorOffset, target.z - offset.z);
  player.updateMatrixWorld();
}

function arcMesh() {
  const uniforms = {
    origin: { value: new THREE.Vector3() },
    flight: { value: new THREE.Vector3() },
    drop: { value: 0 },
    clock: { value: 0 },
    tint: { value: new THREE.Color() },
  };
  // A ribbon facing each eye, with a moving white highlight inside a soft edge.
  const arc = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1, 1, 48),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
      uniform vec3 origin, flight;
      uniform float drop;
      varying vec2 st;
      void main() {
        st=uv;
        float t=uv.y;
        vec3 p=origin+flight*t-vec3(0.,drop*t*t,0.);
        vec3 tangent=flight-vec3(0.,2.*drop*t,0.);
        vec3 side=cross(tangent,cameraPosition-p);
        side/=max(.00001,length(side));
        p+=side*(uv.x-.5)*(.026+.011*distance(cameraPosition,p));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
      fragmentShader: `
      varying vec2 st;
      uniform float clock;
      uniform vec3 tint;
      void main() {
        float r=abs(st.x*2.-1.);
        float glint=smoothstep(.63,1.,cos(19.*st.y-clock*7.));
        float core=1.-smoothstep(.14,.42,r);
        float alpha=(core+.49*pow(1.-r,2.))*smoothstep(.0,.05,st.y);
        gl_FragColor=vec4(mix(tint,vec3(1.),.72*glint*core),min(alpha,1.));
        #include <colorspace_fragment>
      }`,
    })
  );
  arc.material.forceSinglePass = true;
  arc.frustumCulled = false;
  arc.renderOrder = 12;
  return arc;
}

function dial(valid) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  g.translate(256, 256);
  const ink = valid ? '#5affe2' : '#ff5059';
  g.shadowColor = ink;
  g.shadowBlur = 18;
  g.fillStyle = valid ? '#042337bb' : '#380917cc';
  g.strokeStyle = ink;
  g.lineWidth = 13;
  g.beginPath();
  g.arc(0, 0, 207, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = '#ffffffdc';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(0, 0, 192, 0, Math.PI * 2);
  g.stroke();
  if (valid) {
    g.fillStyle = ink;
    for (let i = 0; i < 24; i++) {
      g.fillRect(-3, 162, 6, 16);
      g.rotate(Math.PI / 12);
    }
    g.fillStyle = '#ffcf5e';
    g.beginPath();
    g.moveTo(0, -164);
    g.lineTo(111, 109);
    g.lineTo(0, 50);
    g.lineTo(-111, 109);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#fffad4';
    g.beginPath();
    g.moveTo(0, -249);
    g.lineTo(45, -198);
    g.lineTo(-45, -198);
    g.fill();
  } else {
    g.lineWidth = 34;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-83, -83);
    g.lineTo(83, 83);
    g.moveTo(83, -83);
    g.lineTo(-83, 83);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export class Teleport {
  constructor(ix) {
    this.ix = ix;
    this.target = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.active = false;
    this.pinned = false;
    this.valid = false;
  }

  makePreview() {
    this.arc = arcMesh();
    this.open = dial(true);
    this.blocked = dial(false);
    this.marker = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.open, transparent: true, depthWrite: false, toneMapped: false })
    );
    this.marker.renderOrder = 13;
    this.ix.scene.add(this.arc, this.marker);
  }

  cancel() {
    this.active = this.valid = this.pinned = false;
    if (this.arc) this.arc.visible = this.marker.visible = false;
  }

  pin() {
    if (!this.valid || this.pinned) return;
    this.pinned = true;
    this.arc.visible = false;
    this.hand.pulse(0.35, 45);
  }

  update(hand, time) {
    const ix = this.ix,
      xr = ix.renderer.xr;
    if (
      !hand?.gamepad ||
      !hand.pointer.visible ||
      !xr.isPresenting ||
      xr.getSession()?.visibilityState !== 'visible' ||
      // The terrain arc cannot target the moving cabin or lift floor.
      ix.world?.launch?.movingFloor || ix.hands.some((h) => h.plunger)
    ) {
      this.cancel();
      return false;
    }
    const stick = hand.stick;
    const start = !this.active;
    if (start && (!hand.snapReady || hand.painting || stick.y > -0.65 || Math.abs(stick.x) > -stick.y))
      return false;
    const releasing = stick.lengthSq() < 0.25 ** 2;
    const pose = (start || releasing) && xr.getFrame()?.getViewerPose(xr.getReferenceSpace())?.transform;
    if ((start || releasing) && !pose) {
      this.cancel();
      return false;
    }
    // Use the last displayed destination and angle on release, ignoring the
    // direction in which the thumbstick springs back to centre.
    if (releasing) {
      hand.snapReady = true;
      if (this.valid && canLand(ix, this.target)) {
        landRig(ix.player, pose, this.target, this.yaw, ix.floorOffset);
        ix.onTeleport();
        hand.pulse(0.54, 65, 2);
        ix.audio.playFlat('tick', { gain: 0.26, rate: 1.12 });
      }
      this.cancel();
      return true;
    }
    hand.pointer.getWorldPosition(this.origin);
    hand.pointer.getWorldQuaternion(this.rotation);
    this.direction.set(0, 0, -1).applyQuaternion(this.rotation);
    const roll = rayRoll(this.rotation);
    if (start) {
      if (!this.arc) this.makePreview();
      hand.snapReady = false;
      this.active = true;
      this.hand = hand;
      this.startRoll = roll;
      this.startYaw = viewerHeading(pose, ix.player);
      this.yaw = this.startYaw;
    }
    if (this.pinned) {
      if (Math.abs(this.direction.y) < 0.985) this.yaw = bearing(this.direction);
    } else {
      if (stick.lengthSq() > 0.52 ** 2) this.yaw = this.startYaw + steer(roll - this.startRoll, stick);
      const duration = traceArc(this.origin, this.direction, this.target);
      if (!duration) {
        this.valid = this.arc.visible = this.marker.visible = false;
        return true;
      }
      const u = this.arc.material.uniforms;
      u.origin.value.copy(this.origin);
      u.flight.value.copy(this.direction).multiplyScalar(duration * SPEED);
      u.drop.value = FALL * duration * duration;
      u.clock.value = time;
      this.arc.visible = true;
    }
    ix.camera.getWorldPosition(viewer);
    const distance = Math.hypot(viewer.x - this.target.x, viewer.z - this.target.z);
    const ok = distance > 0.53 && canLand(ix, this.target);
    if (ok && !this.valid) hand.pulse(0.18, 25);
    this.valid = ok;
    this.arc.material.uniforms.tint.value.setHex(ok ? 0x56ffe2 : 0xff4053);
    this.marker.visible = true;
    this.marker.material.map = ok ? this.open : this.blocked;
    this.marker.position.copy(this.target);
    // Keep the near edge on the surface. At grazing angles lift the back
    // of the dial so the arrow remains readable across the shallow lake.
    const size = clamp(0.85 + distance * 0.095, 1.05, 2.3);
    this.marker.scale.setScalar(size);
    terrainNormal(this.target.x, this.target.z, normal);
    viewer.sub(this.target).normalize();
    const lift = clamp(0.38 - normal.dot(viewer), 0, 0.45);
    axis.crossVectors(normal, viewer).normalize();
    normal.applyAxisAngle(axis, lift);
    this.marker.position.y += 0.085 + size * 0.42 * Math.sin(lift);
    this.marker.quaternion.setFromUnitVectors(UP, normal);
    this.marker.rotateY(this.yaw);
    return true;
  }
}
