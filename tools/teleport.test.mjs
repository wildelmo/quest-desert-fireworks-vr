import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Quaternion, Euler, Vector2, Vector3 } from 'three';
import { canLand, landRig, rayRoll, steer, traceArc, Teleport } from '../src/teleport.js';
import { campFootprint } from '../src/camp.js';
import { ARCH } from '../src/echo-shore.js';
import { terrainHeight, TERRAIN_SIZE } from '../src/terrain.js';

const rotation = (pitch, yaw, roll) => new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'));
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' differs from ' + b);

test('arc follows aim and ends on the sampled terrain, including downhill', () => {
  for (const [x, z] of [
    [0, 0],
    [30, 55],
    [-87, 157],
  ]) {
    const origin = new Vector3(x, terrainHeight(x, z) + 1.3, z);
    const target = new Vector3();
    let previous = 0;
    for (const y of [-0.8, -0.2, 0, 0.4]) {
      const dir = new Vector3(0, y, -1).normalize();
      const t = traceArc(origin, dir, target);
      assert.ok(t > previous);
      previous = t;
      close(target.y, terrainHeight(target.x, target.z));
      close(target.x, x);
      assert.ok(target.z < z);
      close(target.y, origin.y + 14.5 * t * dir.y - 7.25 * t * t, 0.002);
    }
    assert.equal(traceArc(origin, new Vector3(0, 1, 0), target), 0);
  }
});

test('teleport arcs can cross the opening but stop at either leg of Echo Arch', () => {
  const along = new Vector3(Math.cos(ARCH.yaw), 0, -Math.sin(ARCH.yaw));
  const aim = new Vector3(-Math.sin(ARCH.yaw), 0, -Math.cos(ARCH.yaw));
  const start = new Vector3(ARCH.x, 1.65, ARCH.z).addScaledVector(aim, -16);
  const target = new Vector3();
  aim.y = 0.52;
  aim.normalize();
  assert.ok(traceArc(start, aim, target) > 0);
  for (const x of [-26, 21]) {
    assert.equal(traceArc(start.clone().addScaledVector(along, x), aim, target), 0);
  }
});

test('wrist roll ignores changes of aim and wraps across the angle boundary', () => {
  const stick = new Vector2(0, -1);
  for (const yaw of [-2, 0, 1.55]) {
    for (const pitch of [-1, 0, 0.6]) {
      close(rayRoll(rotation(pitch, yaw, -0.7)), -0.7);
    }
  }
  close(steer(0.06, stick), 0);
  close(steer(2 * Math.PI - 0.06, stick), 0);
  close(steer(1.5, stick), Math.PI);
  close(steer(-0.7, stick), -steer(0.7, stick));
  close(steer(0, new Vector2(1, 0)), -Math.PI / 2);
});

test('arrival puts the actual eyes over the mark regardless of room origin, pitch or previous turn', () => {
  const player = new Group();
  const target = new Vector3(-13, 3.4, 47);
  const position = new Vector3(-0.65, 1.32, 1.15);
  for (const yaw of [-Math.PI, 0, 0.9, 1.7]) {
    const orientation = rotation(0.6, -1.25, 0.15);
    landRig(player, { orientation, position }, target, yaw, 0.4);
    const eyes = player.localToWorld(position.clone());
    close(eyes.x, target.x);
    close(eyes.z, target.z);
    close(eyes.y, target.y + position.y + 0.4);
    const forward = new Vector3(0, 0, -1)
      .applyQuaternion(orientation)
      .applyQuaternion(player.quaternion)
      .setY(0)
      .normalize();
    close(forward.x, -Math.sin(yaw));
    close(forward.z, -Math.cos(yaw));
  }
});

test('landings exclude the stand, static obstacles, planted items and map edges', () => {
  const rack = new Group();
  rack.position.set(-2, 0, -2);
  const ix = {
    world: { stand: { rack }, camp: campFootprint(rack), landingObstacles: [{ x: 0, z: 2, radius: 0.7 }] },
    fireworks: { items: [{ state: 'planted', root: { position: new Vector3(0, 0, -4) } }] },
  };
  assert.equal(canLand(ix, new Vector3(2, 0, -1)), true);
  for (const p of [
    rack.position,
    new Vector3(-2, 0, -2.37),
    new Vector3(0, 0, 2),
    new Vector3(0, 0, -4),
    new Vector3(TERRAIN_SIZE / 2, 0, 0),
  ]) {
    assert.equal(canLand(ix, p), false);
  }
});

test('the open counter blocks a stick step without changing a tracked head pose', () => {
  const rack = new Group();
  rack.rotation.y = Math.PI / 2;
  const camp = campFootprint(rack, [{ x: 2, z: 2, radius: .5 }]);
  const head = new Vector3(.76, 1.65, 0);
  const delta = new Vector3(-.08, 0, .05);
  camp.limitWalk(head, delta);
  assert.equal(delta.x, 0);
  assert.equal(delta.z, .05);
  assert.equal(head.x, .76);
  assert.equal(camp.blocked(new Vector3(-1,0,0)),false);
  assert.equal(camp.blocked(new Vector3(-4.32,0,0)),false);
  assert.ok(!camp.hitsStand(new Vector3(0,1.25,0)));
  assert.equal(camp.blocked(new Vector3(2,0,2)),true);
  // Leaning past a boundary must leave an escape route.
  camp.limitWalk(head.set(.69,1.65,0), delta.set(.08,0,0));
  assert.equal(delta.x, .08);
});

test('a missing controller pose cancels, even with a valid destination and centered stick', () => {
  const tp = new Teleport({ renderer: { xr: { isPresenting: true } } });
  tp.active = tp.pinned = tp.valid = true;
  tp.arc = { visible: true };
  tp.marker = { visible: true };
  tp.update({ gamepad: {}, pointer: { visible: false }, stick: new Vector2() }, 0);
  assert.equal(tp.active || tp.pinned || tp.marker.visible || tp.arc.visible, false);
});
