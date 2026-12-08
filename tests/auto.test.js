import test from 'node:test';
import assert from 'node:assert/strict';
import { backdrop } from '../src/index.js';
import { lens, pixels, createFilters } from '../src/live.js';

function install(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() =>
      previous
        ? Object.defineProperty(globalThis, name, previous)
        : delete globalThis[name],
    );
  }
}

test('auto selects only a single decorative viewport medium or a marked source', (t) => {
  install(t, {
    innerWidth: 360,
    innerHeight: 720,
    getComputedStyle: (el) => el.css,
  });
  const attrs = new Map();
  const media = {
    matches: () => true,
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => attrs.get(k),
    css: { position: 'fixed', pointerEvents: 'none' },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 360, bottom: 720 }),
  };
  const root = { previousElementSibling: media };
  assert.equal(backdrop(root), media);
  root.firstElementChild = { ...media };
  assert.equal(backdrop(root), undefined);
  root.firstElementChild = null;
  media.css.pointerEvents = 'auto';
  assert.equal(backdrop(root), undefined);
  attrs.set('data-glass-source', '');
  assert.equal(backdrop(root), media);
  attrs.set('data-rg-layer', '');
  assert.equal(backdrop(root), undefined);
});

test('lens samples inward on all four edges with a neutral face and transparent outer corners', () => {
  const g = lens(100, 44, 999);
  assert.equal(g.r, 22);
  const data = new Uint8ClampedArray(4 * g.width * g.height);
  pixels(g, data, true);
  const at = (x, y) =>
    Array.from(data.slice(4 * (y * g.width + x), 4 * (y * g.width + x + 1)));
  const x = g.width / 2,
    y = g.height / 2;
  assert.deepEqual(at(x, y), [128, 128, 128, 255]);
  assert.equal(at(0, 0)[3], 0);
  assert.ok(at(0, y)[0] > 128 && at(g.width - 1, y)[0] < 128);
  assert.ok(at(x, 0)[1] > 128 && at(x, g.height - 1)[1] < 128);
  assert.ok(lens(3000, 2000, 20).width <= 384);
  assert.equal(lens(44, 44, 22, 0, 0).travel, 0);
});

function element() {
  const attrs = new Map(),
    styles = new Map();
  return {
    offsetWidth: 48,
    offsetHeight: 48,
    left: 20,
    children: [],
    append(child) {
      child.parent = this;
      this.children.push(child);
    },
    insertBefore(child, before) {
      child.remove();
      child.parent = this;
      this.children.splice(this.children.indexOf(before), 0, child);
    },
    remove() {
      if (this.parent)
        this.parent.children = this.parent.children.filter((c) => c !== this);
    },
    getBoundingClientRect() {
      return { left: this.left, top: 20, width: 48, height: 48 };
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    getAttribute: (k) => attrs.get(k),
    style: {
      getPropertyValue: (k) => styles.get(k) || '',
      getPropertyPriority: () => '',
      setProperty: (k, v) => styles.set(k, v),
      removeProperty: (k) => styles.delete(k),
    },
  };
}
for (const portable of [false, true])
  test(
    'live filters share maps, track changes, respect reduced transparency and release resources (' +
      (portable ? 'layer' : 'backdrop') +
      ')',
    (t) => {
      const body = element(),
        root = { getRootNode: () => ({ body }) },
        a = element(),
        b = element(),
        layer = portable ? element() : null;
      let frame,
        created = 0,
        change;
      const reduced = {
        matches: false,
        addEventListener: (_, fn) => (change = fn),
        removeEventListener() {},
      };
      install(t, {
        window: { addEventListener() {}, removeEventListener() {} },
        document: {
          createElementNS: element,
          createElement: () => ({
            getContext: () => ({
              createImageData: (w, h) => ({
                data: new Uint8ClampedArray(w * h * 4),
              }),
              putImageData() {},
            }),
            toDataURL: () => {
              created++;
              return 'data:image/png;base64,AA==';
            },
          }),
        },
        matchMedia: () => reduced,
        getComputedStyle: () => ({ borderTopLeftRadius: '50%' }),
        ResizeObserver: class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
        requestAnimationFrame: (fn) => {
          frame = fn;
          return 1;
        },
        cancelAnimationFrame() {},
      });
      const filters = createFilters(root, {}, layer);
      const items = new Map([
        [a, {}],
        [b, {}],
      ]);
      filters.sync(items);
      frame();
      assert.equal(created, 1);
      assert.equal(filters.active, true);
      if (layer) {
        assert.match(layer.style.getPropertyValue('filter'), /rg-page/);
        const image = body.children[0].children[0].children[0].children[0];
        a.left += 20;
        filters.move(a);
        assert.equal(image.getAttribute('x'), '20');
      } else assert.match(a.style.getPropertyValue('--rg-backdrop'), /rg-lens/);
      items.delete(a);
      filters.sync(items);
      frame();
      assert.equal(created, 1);
      assert.equal(a.style.getPropertyValue('--rg-backdrop'), '');
      reduced.matches = true;
      change();
      frame();
      assert.equal(filters.active, false);
      if (layer) assert.equal(layer.style.getPropertyValue('filter'), '');
      reduced.matches = false;
      change();
      frame();
      assert.equal(filters.active, true);
      filters.destroy();
      assert.equal(body.children.length, 0);
      assert.equal(b.style.getPropertyValue('--rg-backdrop'), '');
      if (layer) assert.equal(layer.style.getPropertyValue('filter'), '');
    },
  );
