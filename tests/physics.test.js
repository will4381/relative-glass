import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Spring,
  bodyMotion,
  flexPose,
  flexQueue,
  flexTarget,
  scaleSpring,
  switchSpring,
  switchTravel,
  switchPreview,
} from '../src/motion.js';
import { cover } from '../src/glass.js';
test('switch lift and release follow their respective physical springs', () => {
  for (const [down, mass, stiffness, damping] of [
    [true, 1.2, 300, 30],
    [false, 1, 350, 26],
  ]) {
    const [hz, ratio] = switchSpring(down);
    const omega = 2 * Math.PI * hz;
    assert.ok(Math.abs(mass * omega ** 2 - stiffness) < 1e-8);
    assert.ok(Math.abs(2 * mass * omega * ratio - damping) < 1e-8);
  }
});
test('same spring state at 30, 60 and 120 Hz', () => {
  const samples = [30, 60, 120].map((rate) => {
    const s = new Spring();
    for (let i = 0; i < rate / 5; i++)
      s.step(1, 1 / rate, ...scaleSpring(44, true));
    return s.x;
  });
  assert.ok(Math.max(...samples) - Math.min(...samples) < 1e-10);
});
test('release crosses its anchor and settles exactly', () => {
  for (const size of [44, 68, 160, 320]) {
    const s = new Spring(1);
    let min = 1;
    for (let i = 0; i < 240; i++)
      min = Math.min(min, s.step(0, 1 / 60, ...scaleSpring(size, false)));
    assert.ok(min < 0);
    assert.equal(s.x, 0);
    assert.equal(s.v, 0);
  }
});
const near = (x, y) =>
  assert.ok(Math.abs(x - y) < 1e-9, x + ' differs from ' + y);
test('44 pt compact button uses its touch origin and separates inside from outside travel', () => {
  const center = flexTarget(100, 0, 44);
  near(center.x, (44 * (100 - 0.75 * 22)) / 2000);
  near(center.xx, 0.04175);
  near(center.lift, 16 / 44);
  near(flexTarget(10, 0, 44).x, 0.055);
  near(flexTarget(10, 0, 44, 44, 42, 22).x, 0.187);
  near(flexTarget(-100, 0, 44).x, -center.x);
  near(flexTarget(100, 100, 44).xx, 0);
});
test('rectangular controls use short side for sensitivity and long side for spring', () => {
  const t = 24 / 116,
    f = flexTarget(140, 60, 208, 68);
  near(f.lift, (16 - 12 * t) / 208);
  near(f.x, (208 * (140 - 0.75 * 104)) / (6000 + 18000 * t));
  near(f.y, (68 * (60 - 0.75 * 34)) / (6000 + 18000 * t));
  near(scaleSpring(208, true)[0], 1 / 0.314);
  near(scaleSpring(119, true)[0], 1 / 0.262);
  near(flexTarget(1, 0, 119).lift, 16 / 119);
  near(flexTarget(1, 0, 120).lift, (16 - (12 * 76) / 116) / 120);
});
test('presentation translates in scaled coordinates and releases with residual velocity', () => {
  const m = bodyMotion(),
    f = flexTarget(100, 0, 44);
  const step = (s, v, h, z) => s.step(v, 1 / 120, h, z);
  let p;
  for (let i = 0; i < 150; i++) p = flexPose(m, f, 44, true, step);
  near(p.xx, 1 + 16 / 44 + 0.04175);
  near(p.yy, 1 + 16 / 44 - 0.04175);
  near(p.px, p.xx * 1.837);
  let min = 0;
  for (let i = 0; i < 300; i++) {
    p = flexPose(m, f, 44, false, step);
    min = Math.min(min, p.px);
  }
  assert.ok(min < 0);
  near(p.px, 0);
  near(p.xx, 1);
  near(p.yy, 1);
});
test('shared frame queue advances every active control exactly once before paint', () => {
  const q = flexQueue(() => {}),
    calls = [];
  const f = (t) => {
    calls.push(t);
    q.request(f);
  };
  q.request(f);
  q.request(f);
  q.flush(5);
  q.flush(8);
  q.cancel(f);
  q.flush(11);
  assert.deepEqual(calls, [5, 8]);
});
test('small and large scale endpoints', () => {
  assert.deepEqual(scaleSpring(44, false), [2.5, 0.375]);
  assert.equal(scaleSpring(160, false)[1], 0.6);
  assert.equal(scaleSpring(44, true)[1], 0.625);
  assert.ok(flexTarget(0, 0, 44).lift > flexTarget(0, 0, 160).lift);
});
test('retargeting preserves momentum', () => {
  const s = new Spring();
  s.step(1, 0.016);
  const x = s.x;
  s.step(0, 0.001);
  assert.ok(s.x > x);
});
test('cover preserves aspect ratio and centers both orientations', () => {
  assert.deepEqual(cover(100, 100, 200, 100), [-50, 0, 200, 100]);
  assert.deepEqual(cover(100, 100, 100, 200), [0, -50, 100, 200]);
});
import { neighborhoods } from '../src/glass.js';
test('any two surfaces can enter and leave a shared field', () => {
  const menu = [40, 40, 44, 44, 22],
    dock = [420, 40, 200, 58, 29];
  assert.equal(neighborhoods([menu, dock], 20).length, 2);
  dock[0] = 150;
  assert.equal(neighborhoods([menu, dock], 20).length, 1);
  dock[0] = 420;
  assert.equal(neighborhoods([menu, dock], 20).length, 2);
});
test('a bridging surface connects both neighbors independent of insertion order', () => {
  const a = [0, 0, 50, 50, 25],
    b = [90, 0, 50, 50, 25],
    c = [180, 0, 50, 50, 25];
  for (const order of [
    [a, c, b],
    [b, a, c],
    [c, b, a],
  ])
    assert.equal(neighborhoods(order, 18)[0].length, 3);
});

test('switch follows the finger between stops and resists excess travel symmetrically', () => {
  assert.equal(switchTravel(0, 11), 0.5);
  assert.equal(switchTravel(1, -22), 0);
  assert.equal(switchTravel(0, 22), 1);
  for (const dx of [1, 15, 60, 500, 1e5]) {
    const a = switchTravel(0, -dx) * 22,
      b = (switchTravel(1, dx) - 1) * 22;
    assert.ok(Math.abs(a + b) < 1e-10);
    assert.ok(b > 0 && b < 12 && b < dx * 0.55);
  }
});
test('208 × 68 capsule reproduces the held UIKit size and release undershoot', () => {
  const m = bodyMotion(),
    f = flexTarget(160, 0, 208, 68);
  const step = (s, v, h, z) => s.step(v, 1 / 120, h, z);
  let pose;
  for (let i = 0; i < 120; i++) pose = flexPose(m, f, 208, true, step);
  assert.ok(Math.abs(208 * pose.xx - 223.26) < 0.1);
  assert.ok(Math.abs(68 * pose.yy - 71.85) < 0.1);
  assert.ok(Math.abs(pose.px - 1.88) < 0.1);
  let min = Infinity;
  for (let i = 0; i < 150; i++) {
    pose = flexPose(m, f, 208, false, step);
    min = Math.min(min, 208 * pose.xx);
  }
  assert.ok(Math.abs(min - 206.58) < 0.2);
  near(pose.xx, 1);
  near(pose.px, 0);
});

import { rangeValue } from '../src/motion.js';
test('slider threshold and gain match the measured UIKit drag', () => {
  near(rangeValue(0.0875, 9, 137), 0.0875);
  assert.ok(Math.abs(rangeValue(0.0875, 77.34, 137) - 0.57898) < 0.001);
  near(rangeValue(0.5, -500, 137), 0);
  near(rangeValue(0.5, 500, 137), 1);
});
test('slider shell lifts, stretches with the pull, and returns', () => {
  const m = bodyMotion(),
    f = flexTarget(77.34, 0, 208, 60, 79.33, 30);
  let p;
  const step = (s, v, h, z) => s.step(v, 1 / 60, h, z);
  for (let i = 0; i < 90; i++) p = flexPose(m, f, 208, true, step);
  assert.ok(Math.abs(p.xx * 208 - 222.8) < 0.2);
  assert.ok(Math.abs(p.yy * 60 - 64) < 0.2);
  assert.ok(p.px > 0.45 && p.px < 0.6);
  for (let i = 0; i < 90; i++) p = flexPose(m, f, 208, false, step);
  near(p.xx, 1);
  near(p.yy, 1);
  near(p.px, 0);
});

test('switch previews before release on long pulls and keeps its color on short pulls', () => {
  assert.equal(switchPreview(1, 1, -22), 1);
  assert.equal(switchPreview(0, 0, 22), 0);
  assert.equal(switchPreview(1, 1, -27), 0);
  assert.equal(switchPreview(0, 0, 27), 1);
  assert.equal(switchPreview(1, 0, 12), 1);
  assert.equal(switchPreview(1, 0, -6), 0);
});
