import test from 'node:test';
import assert from 'node:assert/strict';
import { backdrop, isWebKit } from '../src/index.js';
import { compact } from '../src/scene.js';
import { crop, gradient, paint } from '../src/paint.js';

function globals(t, values) {
  for (const [k, v] of Object.entries(values)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true });
    t.after(() =>
      old ? Object.defineProperty(globalThis, k, old) : delete globalThis[k],
    );
  }
}
const rect = (left, top, width, height) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});
const at = (...args) => ({ getBoundingClientRect: () => rect(...args) });

test('WebKit routing includes iOS browsers without rerouting desktop Chromium or Firefox', () => {
  for (const suffix of [
    'Version/26 Safari/605',
    'CriOS/140 Mobile Safari/604',
    'FxiOS/140 Mobile Safari/605',
    'Mobile/15E148',
  ])
    assert.ok(isWebKit('AppleWebKit/605.1 ' + suffix));
  assert.equal(isWebKit('AppleWebKit/537.36 Chrome/140 Safari/537.36'), false);
  assert.equal(isWebKit('Gecko/20100101 Firefox/145'), false);
});
test('mobile toolbar height and hidden canvases do not misroute auto mode', (t) => {
  globals(t, {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { width: 390, height: 742 },
    getComputedStyle: () => ({ position: 'fixed', pointerEvents: 'none' }),
  });
  const canvas = {
    ...at(0, 0, 390, 742),
    matches: () => true,
    hasAttribute: () => false,
  };
  const root = { previousElementSibling: canvas };
  assert.equal(backdrop(root), canvas);
  canvas.hidden = true;
  assert.equal(backdrop(root), undefined);
});
test('small adjacent lenses share a compact buffer, distant and large scenes keep tiling', () => {
  assert.ok(
    compact([
      [160, 400, 136, 48],
      [266, 400, 48, 48],
    ]),
  );
  assert.ok(
    !compact([
      [10, 50, 50, 50],
      [900, 620, 48, 48],
    ]),
  );
  assert.ok(!compact(Array(17).fill([0, 0, 10, 10])));
});
test('paint bounds include pull and blur, clamp to the viewport and exclude offscreen controls', () => {
  assert.deepEqual(
    crop([at(20, 300, 48, 48), at(800, 1200, 44, 44)], 390, 844),
    { left: 0, top: 204, right: 164, bottom: 444 },
  );
  assert.equal(crop([at(0, 1000, 44, 44)], 390, 844), null);
});
test('computed gradient stops preserve nested color functions and interpolate positions', () => {
  const stops = [];
  gradient(
    {
      createLinearGradient: () => ({
        addColorStop: (...args) => stops.push(args),
      }),
    },
    'linear-gradient(145deg, rgb(7, 34, 64), rgb(20, 102, 140) 45%, red, blue)',
    390,
    844,
  );
  assert.deepEqual(
    stops.map(([p, c]) => [Number(p.toFixed(6)), c]),
    [
      [0, 'rgb(7, 34, 64)'],
      [0.45, 'rgb(20, 102, 140)'],
      [0.725, 'red'],
      [1, 'blue'],
    ],
  );
});
test('scrolling changes sampled text coordinates, excludes private content and bounds the texture', (t) => {
  let line = 340,
    current,
    draws = [];
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      setTransform(...matrix) {
        current = matrix;
      },
      measureText: () => ({ width: 100 }),
      fillText: (value) => draws.push([value, current]),
    },
    { get: (o, k) => o[k] ?? (() => {}) },
  );
  const style = {
    backgroundImage: 'none',
    borderTopLeftRadius: '0px',
    backgroundColor: 'white',
    transform: 'none',
    opacity: '1',
    overflowX: 'auto',
    overflowY: 'auto',
    fontSize: '20px',
  };
  const text = { nodeType: 3, data: 'Visible', length: 7 };
  const page = {
    ...at(0, 0, 390, 844),
    tagName: 'MAIN',
    offsetWidth: 390,
    offsetHeight: 844,
    hasAttribute: () => false,
    childNodes: [
      text,
      { nodeType: 1, tagName: 'INPUT' },
      {
        nodeType: 1,
        tagName: 'DIV',
        hasAttribute: (k) => k === 'data-glass-private',
      },
    ],
  };
  const range = {
    setStart() {},
    setEnd() {},
    getClientRects: () => [{}],
    getBoundingClientRect: () => rect(90, line, 100, 20),
  };
  globals(t, {
    document: { createRange: () => range },
    getComputedStyle: () => style,
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 3,
    DOMMatrix: class {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      is2D = true;
    },
  });
  const canvas = { getContext: () => ctx },
    controls = [at(100, 340, 60, 44)];
  assert.deepEqual(paint(canvas, page, controls), [4, 244, 252, 236]);
  assert.deepEqual([canvas.width, canvas.height], [378, 354]);
  line -= 20;
  paint(canvas, page, controls);
  assert.deepEqual(
    draws.map(([s]) => s),
    ['Visible', 'Visible'],
  );
  assert.equal(draws[0][1][5] - draws[1][1][5], 30);
});
