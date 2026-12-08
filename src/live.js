// Only the lens geometry becomes an image. The browser composites the actual
// page through it, so scrolling, text edits and video require no JS uploads.
const ns = 'http://www.w3.org/2000/svg';
let sequence = 0;
function node(tag, attrs, parent) {
  const el = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.append(el);
  return el;
}

// Same inward ray and rounded-box normal as the WebGL clear/regular profiles.
// Bound the map resolution independently of screen DPR, including on tablets.
export function lens(w, h, r, regular = 0, bend = 42, depth = 21) {
  const size = Math.min(w, h),
    a = size / 68,
    frost = Math.min(1, Math.max(0, regular));
  const mix = (x, y) => x + (y - x) * frost;
  const travel = (mix(Math.min(60, 44.2 * a), 34 * a) * bend) / 42;
  const band = Math.max(
    0.5,
    (mix(Math.min(20, 25 * a), Math.min(20, 17 * a)) * depth) / 21,
  );
  const ratio = Math.min(1.5, 384 / Math.max(w, h));
  return {
    w,
    h,
    r: Math.min(size / 2, Math.max(0, r)),
    travel,
    band,
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
  };
}

export function pixels(
  { w, h, r, travel, band, width, height },
  data,
  layer = false,
) {
  let i = 0;
  for (let y = 0; y < height; y++) {
    const py = ((y + 0.5) * h) / height - h / 2,
      qy = Math.abs(py) - h / 2 + r;
    for (let x = 0; x < width; x++) {
      const px = ((x + 0.5) * w) / width - w / 2,
        qx = Math.abs(px) - w / 2 + r;
      const u = Math.max(0, qx),
        v = Math.max(0, qy),
        len = Math.sqrt(u * u + v * v);
      const edge = r - len - Math.min(0, Math.max(qx, qy));
      const t = Math.max(0, Math.min(1, 1 - edge / band));
      const arc = 1 - Math.sqrt(1 - t * t);
      const nx = len ? u / len : +(qx > qy),
        ny = len ? v / len : +(qx <= qy);
      // Use 128 as the exact neutral channel. The component transfer below
      // moves this 8-bit value to 0.5 before displacement.
      const k =
        -127 *
        (layer ? Math.max(-1, Math.min(1, travel / 64)) : Math.sign(travel)) *
        arc;
      data[i++] = 128 + k * nx * Math.sign(px);
      data[i++] = 128 + k * ny * Math.sign(py);
      data[i++] = 128;
      data[i++] = layer ? 255 * Math.max(0, Math.min(1, edge + 0.5)) : 255;
    }
  }
}

function make(defs, geometry, layer) {
  const { w, h, width, height, travel } = geometry;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  pixels(geometry, image.data, layer);
  ctx.putImageData(image, 0, 0);
  const href = canvas.toDataURL();
  if (!href.startsWith('data:image/png')) throw Error('Lens unavailable');
  if (layer) return { href, refs: 0 };
  const id = 'rg-lens-' + ++sequence;
  const filter = node(
    'filter',
    {
      id,
      filterUnits: 'userSpaceOnUse',
      x: 0,
      y: 0,
      width: w,
      height: h,
      'color-interpolation-filters': 'sRGB',
    },
    defs,
  );
  node(
    'feImage',
    {
      href,
      x: 0,
      y: 0,
      width: w,
      height: h,
      preserveAspectRatio: 'none',
      result: 'map',
    },
    filter,
  );
  const center = node(
    'feComponentTransfer',
    { in: 'map', result: 'offset' },
    filter,
  );
  for (const axis of ['R', 'G'])
    node('feFunc' + axis, { type: 'linear', intercept: -0.5 / 255 }, center);
  node(
    'feDisplacementMap',
    {
      in: 'SourceGraphic',
      in2: 'offset',
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      scale: (2 * Math.abs(travel) * 255) / 254,
    },
    filter,
  );
  return { filter, id, refs: 0 };
}

// Composite only the lens footprints over the original. Pixels outside
// stay unchanged, including transparent regions and subpixel text.
function layerFilter(defs, layer) {
  const id = 'rg-page-' + ++sequence;
  const filter = node(
    'filter',
    {
      id,
      x: 0,
      y: 0,
      width: '100%',
      height: '100%',
      'color-interpolation-filters': 'sRGB',
    },
    defs,
  );
  const merge = node('feMerge', { result: 'maps' }, filter);
  const center = node(
    'feComponentTransfer',
    { in: 'maps', result: 'offset' },
    filter,
  );
  for (const axis of ['R', 'G'])
    node('feFunc' + axis, { type: 'linear', intercept: -0.5 / 255 }, center);
  node(
    'feDisplacementMap',
    {
      in: 'SourceGraphic',
      in2: 'offset',
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      scale: (128 * 255) / 254,
      result: 'warped',
    },
    filter,
  );
  node(
    'feComposite',
    { in: 'warped', in2: 'maps', operator: 'in', result: 'inside' },
    filter,
  );
  const output = node('feMerge', {}, filter);
  node('feMergeNode', { in: 'SourceGraphic' }, output);
  node('feMergeNode', { in: 'inside' }, output);
  const old = layer.style.getPropertyValue('filter'),
    priority = layer.style.getPropertyPriority('filter');
  let count = 0;
  return function add(href) {
    const result = 'lens' + ++sequence;
    const image = node(
      'feImage',
      { href, preserveAspectRatio: 'none', result },
      filter,
    );
    filter.insertBefore(image, merge);
    const input = node('feMergeNode', { in: result }, merge);
    if (!count++) {
      layer.setAttribute('data-rg-filtered', '');
      layer.style.setProperty('filter', 'url("#' + id + '")');
    }
    return {
      move(rect, base) {
        for (const [key, v] of Object.entries({
          x: rect.left - base.left,
          y: rect.top - base.top,
          width: rect.width,
          height: rect.height,
        }))
          if (image.getAttribute(key) !== String(v)) image.setAttribute(key, v);
      },
      remove() {
        image.remove();
        input.remove();
        if (!--count) {
          layer.removeAttribute('data-rg-filtered');
          if (old) layer.style.setProperty('filter', old, priority);
          else layer.style.removeProperty('filter');
        }
      },
    };
  };
}

export function createFilters(root, options, layer) {
  const tree = root.getRootNode();
  const svg = node(
    'svg',
    {
      'aria-hidden': 'true',
      width: 0,
      height: 0,
      style: 'position:absolute;pointer-events:none;overflow:hidden',
    },
    tree.body || tree,
  );
  const defs = node('defs', {}, svg),
    cache = new Map(),
    items = new Map();
  const reduced = matchMedia('(prefers-reduced-transparency: reduce)');
  const prop = '--rg-backdrop',
    add = layer && layerFilter(defs, layer);
  function release(el, state) {
    const old = cache.get(state.key);
    if (!old) return;
    state.map?.remove();
    state.map = null;
    if (!--old.refs) {
      old.filter?.remove();
      cache.delete(state.key);
    }
    state.key = null;
    if (state.value) el.style.setProperty(prop, state.value, state.priority);
    else el.style.removeProperty(prop);
  }
  let frame = 0;
  const pending = new Set();
  function schedule(el) {
    pending.add(el);
    if (!frame) frame = requestAnimationFrame(flush);
  }
  function flush() {
    frame = 0;
    // Layout reads precede SVG/style writes. Transforms during a press do
    // not change the border box or cause a map rebuild.
    const changes = [],
      base = layer?.getBoundingClientRect();
    for (const el of pending) {
      const state = items.get(el);
      if (!state) continue;
      const w = el.offsetWidth,
        h = el.offsetHeight;
      if (reduced.matches || !state.visible || !w || !h) {
        changes.push([el, state]);
        continue;
      }
      const corner = getComputedStyle(el).borderTopLeftRadius;
      const r =
        (parseFloat(corner) || 0) *
        (corner.includes('%') ? Math.min(w, h) / 100 : 1);
      const g = lens(w, h, r, options.regular, options.bend, options.depth);
      changes.push([
        el,
        state,
        g,
        JSON.stringify(g),
        layer && el.getBoundingClientRect(),
      ]);
    }
    pending.clear();
    for (const [el, state, g, key, rect] of changes) {
      if (!g) {
        release(el, state);
        continue;
      }
      if (state.key !== key) {
        release(el, state);
        try {
          if (!cache.has(key)) cache.set(key, make(defs, g, layer));
        } catch {
          continue;
        }
        cache.get(key).refs++;
        state.key = key;
        if (add) state.map = add(cache.get(key).href);
      }
      state.map?.move(rect, base);
      const blur = Math.max(0, options.blur ?? 1 + 5 * (options.regular || 0));
      const value =
        'blur(' +
        blur +
        'px) saturate(140%)' +
        (layer ? '' : ' url("#' + cache.get(key).id + '")');
      if (el.style.getPropertyValue(prop) !== value)
        el.style.setProperty(prop, value);
    }
  }
  const resize = new ResizeObserver((list) => {
    for (const { target } of list) target === layer ? all() : schedule(target);
  });
  const visibility =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(
          (list) => {
            for (const { target, isIntersecting } of list) {
              const state = items.get(target);
              if (state) {
                state.visible = isIntersecting;
                schedule(target);
              }
            }
          },
          { rootMargin: '96px' },
        );
  const all = () => {
    for (const el of items.keys()) schedule(el);
  };
  const scroll = (e) => {
    if (!layer.contains(e.target instanceof Node ? e.target : null)) all();
  };
  if (layer) {
    resize.observe(layer);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', all);
  }
  reduced.addEventListener('change', all);
  return {
    move(el) {
      const map = items.get(el)?.map;
      if (map)
        map.move(el.getBoundingClientRect(), layer.getBoundingClientRect());
    },
    get active() {
      return !reduced.matches && cache.size > 0;
    },
    sync(entries) {
      for (const [el, state] of items)
        if (!entries.has(el)) {
          resize.unobserve(el);
          visibility?.unobserve(el);
          release(el, state);
          items.delete(el);
        }
      for (const el of entries.keys())
        if (!items.has(el)) {
          items.set(el, {
            visible: !visibility,
            value: el.style.getPropertyValue(prop),
            priority: el.style.getPropertyPriority(prop),
          });
          resize.observe(el, { box: 'border-box' });
          visibility?.observe(el);
        }
      all();
    },
    destroy() {
      if (layer) {
        window.removeEventListener('scroll', scroll, true);
        window.removeEventListener('resize', all);
      }
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility?.disconnect();
      reduced.removeEventListener('change', all);
      for (const [el, state] of items) release(el, state);
      items.clear();
      pending.clear();
      svg.remove();
    },
  };
}
