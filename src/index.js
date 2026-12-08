import { createScene } from './scene.js';
import { attachDOMScene } from './dom.js';

// Prefer a deliberately marked backdrop. Never guess from arbitrary images
// inside a feed. A decorative viewport layer is a common unambiguous case.
export function backdrop(root) {
  const candidates = [root.previousElementSibling, root.firstElementChild];
  const media = candidates.filter(
    (el) =>
      el?.matches('img,video,canvas') && !el.hasAttribute('data-rg-layer'),
  );
  const marked = media.find((el) => el.hasAttribute('data-glass-source'));
  if (marked) return marked;
  const matches = media.filter((el) => {
    const css = getComputedStyle(el);
    if (
      !['fixed', 'absolute'].includes(css.position) ||
      css.visibility === 'hidden' ||
      css.opacity === '0' ||
      (css.pointerEvents !== 'none' &&
        el.getAttribute('aria-hidden') !== 'true' &&
        el.getAttribute('alt') !== '')
    )
      return false;
    const r = el.getBoundingClientRect();
    return (
      r.left <= 1 &&
      r.top <= 1 &&
      r.right >= innerWidth - 1 &&
      r.bottom >= innerHeight - 1
    );
  });
  return matches.length === 1 ? matches[0] : undefined;
}

// A normal SVG filter on a dedicated background also works on engines
// without SVG backdrop filters. Never filter an ancestor of the controls.
function background(root, selector = '[data-glass]') {
  let prev = root.previousElementSibling;
  while (prev?.hidden) prev = prev.previousElementSibling;
  return [prev, root.firstElementChild].find((el) => {
    if (!el || el.hidden || el.hasAttribute('data-rg-layer')) return false;
    const marked = el.hasAttribute('data-glass-background');
    if (!marked && !el.matches('main,section,article,div,img,canvas,video'))
      return false;
    const css = getComputedStyle(el);
    if (!el.hasAttribute('data-rg-filtered') && css.filter !== 'none')
      return false;
    if (!marked && css.position !== 'fixed') return false;
    if (el.matches(selector) || el.querySelector(selector)) return false;
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      (marked ||
        (r.left <= 1 &&
          r.top <= 1 &&
          r.right >= innerWidth - 1 &&
          r.bottom >= innerHeight - 1))
    );
  });
}

function live(root, options, layer) {
  // CSS.supports alone also succeeds on engines that silently skip the SVG.
  const native =
    options.render !== 'layer' &&
    /(?:Chrome|Chromium)\//.test(navigator.userAgent) &&
    CSS.supports('backdrop-filter', 'url("#rg") blur(1px)');
  if (
    typeof ResizeObserver === 'undefined' ||
    (!native && (!layer || !CSS.supports('filter', 'url("#rg")')))
  )
    return attachDOMScene(root, options);
  if (native) layer = null;
  let filters,
    entries,
    dead = false,
    pending = false;
  const settings = { ...options };
  const dom = attachDOMScene(
    root,
    options,
    (current) => {
      entries = current;
      if (filters) filters.sync(entries);
      else if (entries.size && !pending) {
        pending = true;
        import('./live.js')
          .then(({ createFilters }) => {
            if (dead) return;
            filters = createFilters(root, settings, layer);
            filters.sync(entries);
          })
          .catch(() => {
            filters?.destroy();
            filters = null;
          });
      }
    },
    layer ? (el) => filters?.move(el) : undefined,
  );
  return {
    ...dom,
    get mode() {
      return filters?.active ? (layer ? 'layer' : 'backdrop') : 'css';
    },
    update(values) {
      Object.assign(settings, values);
      dom.update(values);
      filters?.sync(entries);
    },
    destroy() {
      dead = true;
      filters?.destroy();
      dom.destroy();
    },
  };
}

export function glass({ root = document.body, ...options } = {}) {
  if (options.render === 'css') return attachDOMScene(root, options);
  const detect = () =>
    ['backdrop', 'layer'].includes(options.render)
      ? null
      : options.source === undefined
        ? backdrop(root)
        : options.source;
  let source = detect(),
    layer = !source && background(root, options.selector),
    dead = false;
  const mount = () =>
    source
      ? createScene(
          root,
          { ...options, source },
          async () => (await import('./glass.js')).Glass,
        )
      : live(root, options, layer);
  let scene = mount();
  function rescan() {
    if (dead) return;
    const next = detect();
    const bg = !next && background(root, options.selector);
    if (next === source && bg === layer) return;
    layer = bg;
    scene.destroy();
    source = next;
    scene = mount();
  }
  let observer;
  if (options.source == null) {
    observer = new MutationObserver(rescan);
    observer.observe(root, { childList: true });
    if (root.parentElement)
      observer.observe(root.parentElement, { childList: true });
  }
  return {
    get mode() {
      return scene.mode;
    },
    update(values) {
      Object.assign(options, values);
      scene.update(values);
    },
    measure() {
      scene.measure();
    },
    refresh() {
      rescan();
      scene.refresh();
    },
    destroy() {
      if (dead) return;
      dead = true;
      observer?.disconnect();
      scene.destroy();
    },
  };
}
export default glass;
