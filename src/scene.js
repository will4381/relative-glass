import { attachDOM, attachDOMScene } from './dom.js';
import { bindFlex, flexQueue } from './motion.js';

// One renderer per stacking context. New matching elements automatically
// share the same distance field, including during transitions and scrolling.
export function createScene(
  root,
  {
    selector = '[data-glass]',
    source,
    sourceRect,
    interactive = true,
    render = 'auto',
    hover = true,
    ...options
  } = {},
  load,
) {
  if (!source || render === 'css' || typeof ResizeObserver === 'undefined')
    return attachDOMScene(root, { ...options, selector, interactive, hover });
  const layer = document.createElement('canvas');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText =
    'position:fixed;left:0;top:0;pointer-events:none;z-index:-1';

  layer.hidden = true;
  layer.setAttribute('data-rg-layer', '');
  // With a backdrop inside the root, paint above it and below later controls.
  if (source.parentElement === root && source.after) {
    layer.style.zIndex = '0';
    source.after(layer);
  } else root.prepend(layer);
  const oldIsolation = root.style.isolation;
  root.style.isolation = 'isolate';
  let engine,
    ok = false,
    frame = 0,
    dead = false,
    active = 0;
  const abort = new AbortController(),
    items = new Map(),
    reduced = matchMedia('(prefers-reduced-transparency: reduce)');
  const listen = (el, type, fn, capture = false) =>
    el.addEventListener(type, fn, {
      capture,
      passive: true,
      signal: abort.signal,
    });
  const schedule = () => {
    if (!dead && !frame) frame = requestAnimationFrame(draw);
  };
  let dirty = true,
    cachedSource,
    lastFallback;
  function measure() {
    dirty = true;
    schedule();
  }
  const ro = new ResizeObserver(measure);
  ro.observe(root);
  function sync() {
    const live = new Set(root.querySelectorAll(selector));
    for (const [el, entry] of items)
      if (
        !live.has(el) ||
        entry.static !== el.hasAttribute('data-glass-static')
      ) {
        entry.release();
        items.delete(el);
      }
    for (const el of live) {
      if (items.has(el) || el === layer) continue;
      const entry = {
        pose: null,
        static: el.hasAttribute('data-glass-static'),
        style: attachDOM(el, { ...options, interactive: false }),
      };
      el.classList.toggle('glass-fallback', lastFallback !== false);
      ro.observe(el);
      const off =
        interactive && !el.hasAttribute('data-glass-static')
          ? bindFlex(
              el,
              (pose) => {
                const pressed = entry.pose?.tracking;
                entry.pose = pose;
                if (engine && (pressed || pose.tracking)) {
                  engine.options.contact = pose.contact;
                  engine.options.press = pose.glow;
                }
              },
              clock,
              hover,
            )
          : null;
      entry.release = () => {
        off?.();
        ro.unobserve(el);
        entry.style.destroy();
      };
      items.set(el, entry);
    }
    measure();
  }
  function aliveSource(s) {
    return (
      !(s instanceof HTMLImageElement && !s.naturalWidth) &&
      !(s instanceof HTMLVideoElement && !s.videoWidth)
    );
  }
  let blocked = false;
  function refresh() {
    if (!engine || !source || !aliveSource(source)) return;
    dirty = true;
    try {
      engine.upload(source);
      blocked = false;
      ok = engine.ready;
    } catch (e) {
      ok = false;
      blocked = true;
      console.warn('Glass backdrop unavailable', e);
    }
    schedule();
  }
  const clock = flexQueue(schedule);
  function draw(now) {
    frame = 0;
    clock.flush(now);
    const fallback = !ok || reduced.matches,
      shapes = [];
    // The flex matrix is axis aligned and centered. Recover neutral geometry
    // once after a layout change, even when that happens halfway through a drag.
    if (lastFallback !== fallback || dirty) {
      for (const el of items.keys())
        el.classList.toggle('glass-fallback', fallback);
      dirty = true;
      lastFallback = fallback;
    }
    if (fallback) layer.hidden = true;
    else {
      const read = dirty || active > 0;
      dirty = false;
      for (const [el, entry] of items) {
        const f = entry.pose,
          xx = f?.xx ?? 1,
          yy = f?.yy ?? 1,
          dx = f?.px ?? 0,
          dy = f?.py ?? 0;
        if (read) {
          const r = el.getBoundingClientRect(),
            css = getComputedStyle(el);
          const w = r.width / xx,
            h = r.height / yy;
          const corner = css.borderTopLeftRadius;
          const radius =
            (parseFloat(corner) || 0) *
            (corner.includes('%') ? Math.min(w, h) / 100 : 1);
          entry.base =
            w && h && css.visibility !== 'hidden' && css.opacity !== '0'
              ? [
                  r.left + r.width / 2 - dx,
                  r.top + r.height / 2 - dy,
                  w,
                  h,
                  radius,
                ]
              : null;
        }
        if (!entry.base) continue;
        const [cx, cy, w, h, radius] = entry.base,
          x = cx + dx,
          y = cy + dy;
        if (
          x + (w * xx) / 2 < 0 ||
          x - (w * xx) / 2 > innerWidth ||
          y + (h * yy) / 2 < 0 ||
          y - (h * yy) / 2 > innerHeight
        )
          continue;
        shapes.push([x, y, w, h, radius, xx, f?.xy ?? 0, yy]);
      }
      if (read && !sourceRect) {
        cachedSource = source.getBoundingClientRect?.() || [
          0,
          0,
          innerWidth,
          innerHeight,
        ];
        if (source instanceof Element) {
          const fit = getComputedStyle(source).objectFit;
          if (fit === 'cover' || fit === 'contain') {
            const w = source.naturalWidth || source.videoWidth || source.width;
            const h =
              source.naturalHeight || source.videoHeight || source.height;
            const r = cachedSource;
            const k = (fit === 'cover' ? Math.max : Math.min)(
              r.width / w,
              r.height / h,
            );
            cachedSource = [
              r.left + (r.width - w * k) / 2,
              r.top + (r.height - h * k) / 2,
              w * k,
              h * k,
            ];
          }
        }
      }
      const rect =
        typeof sourceRect === 'function'
          ? sourceRect()
          : sourceRect || cachedSource;
      const map = Array.isArray(rect)
        ? rect
        : [rect.left, rect.top, rect.width, rect.height];
      if (!map[2] || !map[3] || !map.every(Number.isFinite)) {
        layer.hidden = true;
        for (const el of items.keys()) el.classList.add('glass-fallback');
        lastFallback = true;
      } else {
        try {
          if (shapes.length === 1) engine.draw(shapes, map);
          else engine.drawScene(shapes, map, innerWidth, innerHeight);
        } catch (error) {
          ok = false;
          layer.hidden = true;
          for (const el of items.keys()) el.classList.add('glass-fallback');
          lastFallback = true;
          console.warn('Glass draw unavailable', error);
        }
      }
    }
    if (active) {
      active = root
        .getAnimations({ subtree: true })
        .filter(
          (a) =>
            a.playState === 'running' &&
            a.effect?.getTiming().iterations !== Infinity,
        ).length;
      if (active) schedule();
      else measure();
    }
  }
  let loading = false;
  async function initialize() {
    if (dead || reduced.matches || engine || loading) return;
    loading = true;
    try {
      const Renderer = await load();
      if (dead || reduced.matches) return;
      engine = new Renderer(layer, {
        retain: true,
        deferCompile: true,
        ...options,
      });
      engine.onstate = (ready) => {
        ok = ready && !!engine.source;
        schedule();
      };
      refresh();
    } catch (error) {
      console.warn(error);
    } finally {
      loading = false;
    }
  }
  const observer = new MutationObserver(sync);
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'data-glass',
      'data-glass-static',
      'id',
      'hidden',
      'open',
      'class',
    ],
  });
  listen(window, 'resize', measure);
  listen(window, 'scroll', measure, true);
  listen(reduced, 'change', () => {
    initialize();
    schedule();
  });
  for (const event of ['transitionrun', 'animationstart'])
    listen(root, event, () => {
      active++;
      schedule();
    });
  for (const event of [
    'transitionend',
    'transitioncancel',
    'animationend',
    'animationcancel',
  ])
    listen(root, event, () => {
      active = Math.max(0, active - 1);
      measure();
    });
  if (source instanceof Element) {
    ro.observe(source);
    listen(source, 'load', refresh);
    listen(source, 'loadeddata', refresh);
    listen(source, 'error', () => {
      ok = false;
      schedule();
    });
  }
  // Decode-driven uploads avoid polling paused videos and duplicate frames.
  let videoFrame;
  if (source instanceof HTMLVideoElement) {
    listen(source, 'seeked', refresh);
    if (source.requestVideoFrameCallback) {
      const next = () => {
        if (dead) return;
        if (!blocked && !reduced.matches && !document.hidden && items.size)
          refresh();
        videoFrame = source.requestVideoFrameCallback(next);
      };
      videoFrame = source.requestVideoFrameCallback(next);
    } else
      listen(source, 'timeupdate', () => {
        if (!blocked && !reduced.matches && !document.hidden && items.size)
          refresh();
      });
  }
  sync();
  requestAnimationFrame(() => setTimeout(initialize, 0));
  return {
    get mode() {
      return !ok || lastFallback || reduced.matches ? 'css' : 'webgl';
    },
    refresh,
    measure,
    update(values) {
      Object.assign(options, values);
      if (engine) Object.assign(engine.options, values);
      for (const entry of items.values()) entry.style.update(values);
      measure();
    },
    destroy() {
      dead = true;
      if (videoFrame != null) source.cancelVideoFrameCallback(videoFrame);
      observer.disconnect();
      ro.disconnect();
      abort.abort();
      cancelAnimationFrame(frame);
      for (const entry of items.values()) entry.release();
      engine?.destroy();
      layer.remove();
      root.style.isolation = oldIsolation;
    },
  };
}
