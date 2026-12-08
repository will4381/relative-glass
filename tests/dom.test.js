import test from 'node:test';
import assert from 'node:assert/strict';
import { surface } from 'relative-glass/lite';
import { attachDOMScene } from '../src/dom.js';
import { Glass } from '../src/glass.js';
import { createScene } from '../src/scene.js';
const attachScene = (root, options) => createScene(root, options, () => Glass);
import { instrument } from './submissions.js';

function element() {
  const classes = new Set(),
    props = new Map(),
    events = new Map();
  return {
    classList: {
      add: (...a) => a.forEach((k) => classes.add(k)),
      remove: (...a) => a.forEach((k) => classes.delete(k)),
      contains: (k) => classes.has(k),
      toggle: (k, b) => (b ? classes.add(k) : classes.delete(k)),
    },
    style: {
      setProperty: (k, v) => props.set(k, v),
      getPropertyValue: (k) => props.get(k) || '',
      getPropertyPriority: () => '',
      removeProperty: (k) => props.delete(k),
    },
    addEventListener: (k, fn) => events.set(k, fn),
    fire: (k, e) => events.get(k)(e),
    setAttribute() {},
    hasAttribute: () => false,
    setPointerCapture() {},
    prepend() {},
    remove() {},
  };
}
function install(t, values) {
  for (const [k, v] of Object.entries(values)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, {
      value: v,
      writable: true,
      configurable: true,
    });
    t.after(() =>
      old ? Object.defineProperty(globalThis, k, old) : delete globalThis[k],
    );
  }
}
test('DOM entry and CSS adapter need no canvas, schedule no idle frames and restore styles', (t) => {
  const root = element(),
    first = element(),
    next = element();
  let sync,
    items = [first];
  root.querySelectorAll = () => items;
  first.classList.add('glass-host');
  first.style.setProperty('--glass-blur', '7px');
  install(t, {
    MutationObserver: class {
      constructor(fn) {
        sync = fn;
      }
      observe() {}
      disconnect() {}
    },
  });
  for (const attach of [attachDOMScene, attachScene]) {
    items = [first];
    const scene = attach(root, { interactive: false, blur: 8 });
    assert.equal(first.style.getPropertyValue('--glass-blur'), '8px');
    scene.update({ blur: 13, tint: [1, 0.5, 0, 0.8] });
    items = [next];
    sync();
    assert.equal(first.style.getPropertyValue('--glass-blur'), '7px');
    assert.ok(first.classList.contains('glass-host'));
    assert.equal(next.style.getPropertyValue('--glass-blur'), '13px');
    assert.match(next.style.getPropertyValue('--glass-wash'), /0.8/);
    scene.destroy();
    assert.ok(!next.classList.contains('glass-fallback'));
  }
});
test('spring frames reuse scene layout and remeasure after scroll', async (t) => {
  const { engine } = instrument(Glass);
  const layer = Object.assign(element(), {
    getContext: () => engine.gl,
    removeEventListener() {},
  });
  const root = element(),
    a = element(),
    b = element(),
    win = element();
  root.querySelectorAll = () => [a, b];
  let rectReads = 0,
    styleReads = 0,
    sourceReads = 0,
    now = 0,
    id = 0;
  const queue = new Map();
  function tick() {
    const frames = [...queue.values()];
    queue.clear();
    now += 1000 / 60;
    for (const fn of frames) fn(now);
  }
  class Rect {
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
  }
  for (const [i, el] of [a, b].entries())
    el.getBoundingClientRect = () => {
      rectReads++;
      return new Rect(20 + i * 280, 80, 44, 44);
    };
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  install(t, {
    document: { ...element(), createElement: () => layer },
    window: win,
    innerWidth: 400,
    innerHeight: 600,
    DOMRect: Rect,
    Element: class {},
    HTMLImageElement: class {},
    HTMLVideoElement: class {},
    ResizeObserver: Observer,
    MutationObserver: Observer,
    matchMedia: () => ({ ...element(), matches: false }),
    requestAnimationFrame: (fn) => {
      queue.set(++id, fn);
      return id;
    },
    cancelAnimationFrame: (k) => queue.delete(k),
    getComputedStyle: () => {
      styleReads++;
      return { borderTopLeftRadius: '50%' };
    },
  });
  const scene = attachScene(root, {
    source: {
      width: 400,
      height: 600,
      getBoundingClientRect() {
        sourceReads++;
        return new Rect(0, 0, 400, 600);
      },
    },
  });
  tick();
  await new Promise((resolve) => setTimeout(resolve, 8));
  tick();
  assert.equal(layer.hidden, false);
  rectReads = styleReads = sourceReads = 0;
  const e = { pointerId: 1, button: 0, clientX: 42, clientY: 102 };
  a.fire('pointerdown', e);
  a.fire('pointermove', { ...e, clientX: 110 });
  for (let i = 0; i < 15; i++) tick();
  assert.match(a.style.transform, /matrix/);
  a.fire('pointerup', e);
  for (let i = 0; i < 240; i++) tick();
  assert.equal(queue.size, 0);
  assert.deepEqual([rectReads, styleReads, sourceReads], [1, 0, 0]);
  win.fire('scroll');
  tick();
  assert.deepEqual([rectReads, styleReads, sourceReads], [3, 2, 1]);
  scene.destroy();
});

test('a missed frame does not slow the compact button rebound', async (t) => {
  const { bindFlex } = await import('../src/motion.js');
  install(t, {
    window: element(),
    document: element(),
    matchMedia: () => ({ matches: false }),
    performance: { now: () => 1000 },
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
  });
  function replay(interval) {
    let tick, pose;
    const el = element();
    el.getBoundingClientRect = () => new DOMRect(0, 0, 44, 44);
    const stop = bindFlex(
      el,
      (p) => {
        pose = p;
      },
      {
        request: (fn) => {
          tick = fn;
          return 1;
        },
        cancel() {},
      },
    );
    const e = { button: 0, pointerId: 1, clientX: 22, clientY: 22 };
    el.fire('pointerdown', e);
    el.fire('pointermove', { ...e, clientX: -98 });
    tick(100);
    tick(900);
    assert.ok(pose.xx > 1.4);
    el.fire('pointerup', e);
    for (let ms = interval; ms <= 200; ms += interval) tick(1000 + ms);
    const rebound = pose.xx;
    tick(2200);
    assert.ok(Math.abs(pose.xx - 1) * 44 < 0.15);
    stop();
    return rebound;
  }
  const slow = replay(200);
  assert.ok(slow < 1);
  assert.ok(Math.abs(slow - replay(10)) < 1e-8);
});

test('single surface exposes CSS mode and releases its inline styles', () => {
  const el = element();
  const control = surface(el, { interactive: false, radius: 12 });
  assert.equal(control.mode, 'css');
  assert.equal(el.style.getPropertyValue('border-radius'), '12px');
  control.destroy();
  assert.equal(el.style.getPropertyValue('border-radius'), '');
});

test('automatic WebKit scene uploads the HTML crop, coalesces scroll, sleeps and tears down', async (t) => {
  const { glass } = await import('relative-glass');
  const { engine, calls } = instrument(Glass);
  const win = { ...element(), removeEventListener() {} };
  const box = {
    left: 0,
    top: 0,
    right: 390,
    bottom: 844,
    width: 390,
    height: 844,
  };
  const page = {
    ...element(),
    tagName: 'MAIN',
    matches: () => false,
    querySelector: () => null,
    hasAttribute: (k) => k === 'data-glass-background',
    getBoundingClientRect: () => box,
    childNodes: [],
    offsetWidth: 390,
    offsetHeight: 844,
  };
  const button = {
    ...element(),
    getBoundingClientRect: () => ({
      left: 130,
      top: 400,
      right: 260,
      bottom: 444,
      width: 130,
      height: 44,
    }),
  };
  const root = {
    ...element(),
    previousElementSibling: page,
    querySelector: () => null,
    querySelectorAll: () => [button],
  };
  const frames = new Map();
  let id = 0;
  function tick() {
    const work = [...frames.values()];
    frames.clear();
    for (const fn of work) fn(performance.now());
  }
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const ctx = new Proxy(
    { globalAlpha: 1 },
    { get: (obj, key) => obj[key] ?? (() => {}) },
  );
  const canvases = [];
  install(t, {
    navigator: { userAgent: 'AppleWebKit/605.1 Version/26 Safari/605.1' },
    window: win,
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 2,
    document: {
      body: page,
      documentElement: page,
      createRange: () => ({}),
      createElement: () => {
        const c = {
          ...element(),
          removeEventListener() {},
          getContext: (type) => (type === '2d' ? ctx : engine.gl),
        };
        canvases.push(c);
        return c;
      },
    },
    DOMMatrix: class {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      is2D = true;
    },
    Element: class {},
    HTMLImageElement: class {},
    HTMLVideoElement: class {},
    ResizeObserver: Observer,
    MutationObserver: Observer,
    matchMedia: () => ({ ...element(), matches: false }),
    requestAnimationFrame: (fn) => {
      frames.set(++id, fn);
      return id;
    },
    cancelAnimationFrame: (k) => frames.delete(k),
    getComputedStyle: () => ({
      filter: 'none',
      opacity: '1',
      transform: 'none',
      backgroundColor: 'white',
      backgroundImage: 'none',
      borderTopLeftRadius: '22px',
      overflowX: 'auto',
      overflowY: 'auto',
    }),
  });
  calls.length = 0;
  const scene = glass({ root, interactive: false });
  assert.equal(scene.mode, 'css');
  for (let i = 0; i < 50 && scene.mode !== 'webgl'; i++) {
    tick();
    await new Promise((r) => setTimeout(r, 4));
  }
  tick();
  assert.equal(scene.mode, 'webgl');
  assert.equal(canvases[1].hidden, false);
  const uploads = () => calls.filter((c) => c.op === 'texImage2D').length;
  assert.equal(uploads(), 1);
  for (let i = 0; i < 20; i++) win.fire('scroll');
  tick();
  tick();
  assert.equal(uploads(), 2);
  assert.equal(frames.size, 0);
  scene.destroy();
  assert.equal(canvases[0].width, 0);
  assert.ok(!button.classList.contains('glass-host'));
});
