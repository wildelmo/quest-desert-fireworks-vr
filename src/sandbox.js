import * as THREE from 'three';
import { clearArch, traceArch } from './echo-shore.js';
import { terrainHeight } from './terrain.js';

const a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  v = new THREE.Vector3();
const point = new THREE.Vector3(),
  axis = new THREE.Vector3();
const flagHits = [];
// A player at the far edge of the placement area must still be able to
// point at the planted piece, including from the portrait camera.
const REACH = 10.6;

// Keep the hit region stable as a slot refills. Thin stems and the low coil
// are difficult to hit using triangle picking alone on a tracked controller.
export function pointed(ix, caster) {
  const { ray } = caster;
  const { stand, restocker, camp } = ix.world;
  let hit = null,
    nearest = REACH + 0.4;
  flagHits.length = 0;
  caster.intersectObject(stand.board, false, flagHits);
  if (flagHits[0]?.distance < REACH) return { exit: true, point: flagHits[0].point };
  const place = ix.world.launch?.console.pick(caster);
  if (place) return place;
  if (camp && ray.distanceSqToPoint(camp.radio)<.043 && ray.origin.distanceToSquared(camp.radio)<36) {
    hit = { radio:true, point:camp.radio };
    nearest = ray.origin.distanceTo(camp.radio);
  }
  for (const item of ix.grabbables()) {
    if (item.holder) continue;
    if (item.flyer) {
      // Sweep both blades and the fuselage. Aiming at an actual wingtip
      // should work from the shelf as well as reaching for it by hand.
      for (const span of item.spans) {
        item.root.localToWorld(a.copy(span.start));
        item.root.localToWorld(b.copy(span.end));
        if (ray.distanceSqToSegment(a, b, point, v) > item.pickRadius ** 2) continue;
        const distance = point.distanceTo(ray.origin);
        if (distance >= nearest || distance < .12) continue;
        hit = { item, point: v.clone(), distance };
        nearest = distance;
      }
      continue;
    }
    const kind = item.type?.kind;
    const stocked = item.state === 'idle' && !item.isTorch;
    const min = stocked && (kind === 'rocket' || kind === 'pinwheel') ? 1.05 - item.root.position.y : 0;
    const top = item.grabTop ?? 0.1;
    item.root.localToWorld(a.set(0, min, 0));
    item.root.localToWorld(b.set(0, top, 0));
    const r =
      kind === 'cake' || kind === 'belt' || kind === 'pinwheel' || kind === 'fountain'
        ? 0.147
        : item.isTorch
          ? 0.078
          : item.pickRadius ?? Math.max(0.075, item.type.bodyR + 0.028);
    const d = ray.distanceSqToSegment(a, b, point, v);
    const distance = point.distanceTo(ray.origin);
    if (d > r * r || distance >= nearest || distance < 0.12) continue;
    hit = { item, point: v.clone(), distance };
    nearest = distance;
  }
  // Shelf plaques also work as selection handles.
  for (const panel of stand.panels) {
    flagHits.length = 0;
    caster.intersectObject(panel, false, flagHits);
    const pick = flagHits[0];
    if (!pick || pick.distance > nearest) continue;
    const { first, count } = panel.userData;
    const slot = restocker.slots[first + Math.min(count - 1, Math.floor(pick.uv.x * count))];
    if (slot.item) return { item: slot.item, point: pick.point, distance: pick.distance };
  }
  return hit;
}

export function placeable(item) {
  return (
    item && !item.orb && !item.flyer && !item.isTorch && item.type.kind !== 'belt' && item.state !== 'active' && item.state !== 'spent'
  );
}
export function canLight(item) {
  return (
    item &&
    !item.isTorch &&
    !item.holder &&
    !item.isLit &&
    (item.state === 'planted' || item.state === 'lying')
  );
}

// Order left-to-right from the viewer's position. Picking an item back up
// before its beat cancels that cue, as does leaving the sandbox.
export function readyCount(ix) {
  let count = 0;
  for (const item of ix.fireworks.items) if (item.state === 'planted' && canLight(item)) count++;
  return count;
}

export function lightRow(ix, light) {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(
    ix.camera.getWorldQuaternion(new THREE.Quaternion())
  );
  const row = [...ix.fireworks.items].filter((item) => item.state === 'planted' && canLight(item));
  row.sort((a, b) => a.root.position.dot(right) - b.root.position.dot(right));
  const session = ix.renderer.xr.getSession();
  const sequence = (ix.rowSequence = (ix.rowSequence ?? 0) + 1);
  row.forEach((item, i) => {
    const run = () => {
      const playing = session ? ix.renderer.xr.getSession() === session : ix.desktop?.enabled;
      if (
        playing &&
        sequence === ix.rowSequence &&
        ix.fireworks.items.has(item) &&
        item.state === 'planted' &&
        canLight(item)
      )
        light(item);
    };
    if (!i) run();
    else ix.fireworks.schedule(0.42 * i, run);
  });
}

export function sand(ix, ray) {
  if (ray.direction.y >= -0.065) return null;
  let t = -ray.origin.y / ray.direction.y;
  for (let j = 0; j < 3; j++) {
    ray.at(t, point);
    const h = terrainHeight(point.x, point.z);
    t = (h - ray.origin.y) / ray.direction.y;
  }
  if (t < 0.45 || t > REACH) return null;
  ray.at(t, point);
  if (!clearArch(point.x, point.z) || traceArch(ray.origin, point)) return null;
  if (ix.world.camp.blocked(point)) return null;
  ix.world.starDrop.rack.worldToLocal(v.copy(point));
  if (Math.abs(v.x) < 0.72 && Math.abs(v.z) < 0.4) return null;
  for (const mark of ix.pads) {
    if (point.distanceToSquared(mark.position) < 0.22) point.copy(mark.position);
  }
  for (const item of ix.fireworks.items) {
    if (item.state === 'planted' && item.root.position.distanceToSquared(point) < 0.058) return null;
  }
  point.y = terrainHeight(point.x, point.z);
  return point.clone();
}

// Common placement path for the desktop and the Quest's seated reach.
export function place(ix, holder, p, tilt = 0, yaw = 0) {
  const item = holder.held;
  if (!p || !placeable(item)) return false;
  ix.scene.attach(item.root);
  item.root.position.copy(p);
  item.root.quaternion.setFromAxisAngle(axis.set(Math.cos(yaw), 0, -Math.sin(yaw)), -tilt);
  if (item.type.kind === 'rocket') faceBadge(item, ix.camera, p);
  item.holder = null;
  item.state = 'planted';
  item.fallVel = 0;
  holder.held = null;
  holder.pulse?.(0.52, 55, 2);
  ix.audio.play('crunch', p, { gain: 0.9, refDistance: 1.2 });
  return true;
}

export function createPads(scene) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const light = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  light.addColorStop(0, '#ffb031b8');
  light.addColorStop(0.54, '#ff9e344c');
  light.addColorStop(1, '#ff931200');
  g.fillStyle = light;
  g.fillRect(0, 0, 128, 128);
  g.lineWidth = 3;
  g.strokeStyle = '#ffda85';
  g.setLineDash([25, 5]);
  g.beginPath();
  g.arc(64, 64, 38, 0, 2 * Math.PI);
  g.stroke();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(0.84, 0.84).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const marks = [[-.97,-3.75],[-.37,-2.85],[.26,-3.75]].map(([x,z]) =>
    ({position:new THREE.Vector3(x,terrainHeight(x,z)+.03,z)}));
  const rings = new THREE.InstancedMesh(geo,mat,marks.length);
  const matrix = new THREE.Matrix4();
  rings.visible=false;
  rings.frustumCulled=false;
  scene.add(rings);
  // Keep picking the three individual marks, draw all open rings together.
  marks.display = (aiming,items) => {
    rings.visible=aiming;
    if(!aiming) return;
    rings.count=0;
    for(const pad of marks) {
      let open=true;
      for(const item of items) {
        if(item.state==='planted' && item.root.position.distanceToSquared(pad.position)<.06) open=false;
      }
      if(open) rings.setMatrixAt(rings.count++,matrix.setPosition(pad.position));
    }
    rings.instanceMatrix.needsUpdate=true;
  };
  return marks;
}
// Only set the yaw at pickup. The rest of the gesture tracks wrist rotation.
function faceBadge(item, camera, origin) {
  camera.getWorldPosition(v).sub(origin);
  item.root.rotateY(Math.atan2(v.x, v.z));
}

export function pickupPose(item, holder, camera, near=false) {
  if (item.beltPts) return;
  let grip = item.type?.kind === 'rocket' ? item.type.stickLen - item.type.bodyLen - 0.1 : item.grabY;
  item.root.scale.setScalar(1);
  if(near) {
    // Close grabs keep the existing tilt and the actual point along a
    // handle. Remove the loose reach offset so the stick sits in the fist.
    const local=item.root.worldToLocal(holder.getWorldPosition(a));
    if(item.isTorch || item.type.kind==='rocket' || item.type.kind==='pinwheel')
      grip=Math.max(.055,Math.min(item.isTorch ? .54 : item.grabTop - .055,local.y));
  } else holder.getWorldQuaternion(item.root.quaternion).invert();
  if (!near && item.type?.kind === 'rocket') faceBadge(item, camera, holder.getWorldPosition(a));
  item.root.position.set(0, -grip, 0).applyQuaternion(item.root.quaternion);
}
export function actionFor(item) {
  if (item.isTorch) return 'Torch';
  if (item.flyer) return item.boom ? 'Boomerang' : 'Sunbird jet';
  const name = item.design.name;
  return canLight(item) ? 'Light ' + name : item.isLit ? name + ' · Lit' : name;
}
