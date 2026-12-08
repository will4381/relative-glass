import test from 'node:test';
import assert from 'node:assert/strict';
import { bindFlex, bodyMotion, flexPose, flexTarget } from '../src/motion.js';
import { defaults } from '../src/glass.js';

function frameTest(t) {
  const old = new Map();
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    matchMedia: () => ({ matches: false }),
    DOMRect: class {
      constructor(left, top, width, height) {
        Object.assign(this, {
          left,
          top,
          width,
          height,
          right: left + width,
          bottom: top + height,
        });
      }
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  t.after(() => {
    for (const [key, value] of old)
      value
        ? Object.defineProperty(globalThis, key, value)
        : delete globalThis[key];
  });
  const attrs = new Map(),
    styles = new Map(),
    frames = new Map(),
    poses = [];
  const el = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => new DOMRect(0, 0, 146, 50),
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    classList: { contains: () => false, add() {}, remove() {} },
    setPointerCapture() {},
    style: {
      setProperty: (k, v) => styles.set(k, v),
      removeProperty: (k) => styles.delete(k),
      getPropertyValue: (k) => styles.get(k) || '',
    },
  });
  let id = 0,
    now = performance.now();
  const stop = bindFlex(el, (p) => poses.push(p), {
    request: (fn) => {
      frames.set(++id, fn);
      return id;
    },
    cancel: (i) => frames.delete(i),
  });
  t.after(stop);
  return {
    el,
    attrs,
    styles,
    frames,
    poses,
    fire(type, x, buttons = 0) {
      el.dispatchEvent(
        Object.assign(new Event(type), {
          button: 0,
          buttons,
          pointerType: 'mouse',
          pointerId: 1,
          clientX: x,
          clientY: 25,
        }),
      );
    },
    tick(n = 180) {
      while (n-- && frames.size) {
        const next = [...frames.values()];
        frames.clear();
        now += 1000 / 60;
        for (const fn of next) fn(now);
      }
    },
  };
}
test('hover lights the facing edge without changing geometry or waking the renderer', (t) => {
  const { el, attrs, styles, frames, poses, fire } = frameTest(t);
  fire('pointerenter', 72);
  fire('pointermove', 145);
  assert.ok(attrs.has('data-rg-highlight'));
  assert.equal(styles.get('--rg-x'), '99%');
  assert.equal(el.style.transform, undefined);
  assert.equal(frames.size, 0);
  assert.equal(poses.length, 0);
  fire('pointerleave', 147);
  assert.equal(attrs.size, 0);
  assert.equal(styles.size, 0);
});
test('mouse drag relaxes outside the hit area, reengages inside and settles on release', (t) => {
  const { fire, tick, poses, frames } = frameTest(t);
  fire('pointerdown', 73, 1);
  tick();
  assert.ok(poses.at(-1).xx > 1 && poses.at(-1).xx < 1.025);
  fire('pointermove', 145, 1);
  tick();
  assert.ok(poses.at(-1).px > 0 && poses.at(-1).px < 2.5);
  fire('pointermove', 200, 1);
  tick();
  assert.equal(poses.at(-1).tracking, false);
  assert.equal(poses.at(-1).xx, 1);
  fire('pointermove', 123, 1);
  tick();
  assert.equal(poses.at(-1).tracking, true);
  fire('pointerup', 123);
  tick();
  assert.equal(poses.at(-1).xx, 1);
  assert.equal(poses.at(-1).px, 0);
  assert.equal(frames.size, 0);
});
test('the 10px playground gap stays open throughout mouse press, pull and return from either side', () => {
  for (const [width, direction] of [
    [146, 1],
    [50, -1],
  ]) {
    const body = bodyMotion();
    for (let i = 0; i < 240; i++) {
      const f = flexTarget(
        i < 30 ? 0 : direction * (width / 2 + 10),
        0,
        width,
        50,
        width / 2,
        25,
        true,
      );
      const p = flexPose(body, f, width, i < 110, (s, v, h, z) =>
        s.step(v, 1 / 120, h, z),
      );
      const gap = 10 - direction * p.px - ((p.xx - 1) * width) / 2;
      // Even at full strength the smooth minimum fills at most width/4
      // on each side. Leave another CSS pixel for antialiasing.
      assert.ok(gap > defaults.joinWidth / 2 + 1);
    }
  }
});
test('extreme pulls ease into a limit while ordinary touch stays on the measured curve', () => {
  assert.equal(flexTarget(100, 0, 44).xx, 0.04175);
  const a = flexTarget(800, 0, 44),
    b = flexTarget(8000, 0, 44);
  assert.ok(a.xx < b.xx && b.xx < 0.115);
});
