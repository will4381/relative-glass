import { bindFlex } from './motion.js';

// This entry has no renderer dependency. Static controls only need glass.css.
export function attachDOM(element, options = {}, onFrame) {
  const added = ['glass-host', 'glass-fallback'].filter(
    (c) => !element.classList.contains(c),
  );
  const wasFallback = element.classList.contains('glass-fallback');
  const saved = new Map();
  const set = (name, value) => {
    if (!saved.has(name))
      saved.set(name, [
        element.style.getPropertyValue(name),
        element.style.getPropertyPriority(name),
      ]);
    element.style.setProperty(name, value);
  };
  function update({ blur, tint, radius }) {
    if (blur != null) set('--glass-blur', Math.max(0, blur) + 'px');
    if (radius != null) set('border-radius', Math.max(0, radius) + 'px');
    if (tint) {
      const [r, g, b, a] = tint;
      set(
        '--glass-wash',
        'rgba(' + [r * 255, g * 255, b * 255, a].join(',') + ')',
      );
    }
  }
  element.classList.add(...added);
  update(options);
  const interactive =
    options.interactive !== false && !element.hasAttribute('data-glass-static');
  const flexible = element.classList.contains('flexible');
  if (interactive)
    for (const k of ['transform', '--glow', '--gx', '--gy', '--ink-scale'])
      saved.set(k, [
        element.style.getPropertyValue(k),
        element.style.getPropertyPriority(k),
      ]);
  const release = interactive
    ? bindFlex(element, onFrame, undefined, options.hover)
    : null;
  return {
    mode: 'css',
    update,
    measure() {},
    refresh() {},
    destroy() {
      release?.();
      if (flexible) element.classList.add('flexible');
      element.classList.remove(...added);
      if (wasFallback) element.classList.add('glass-fallback');
      for (const [name, [value, priority]] of saved)
        element.style.setProperty(name, value, priority);
    },
  };
}

export function attachDOMScene(
  root,
  { selector = '[data-glass]', ...options } = {},
  onSync,
  onMove,
) {
  const entries = new Map();
  function sync() {
    const live = new Set(root.querySelectorAll(selector));
    for (const [el, entry] of entries)
      if (
        !live.has(el) ||
        entry.static !== el.hasAttribute('data-glass-static')
      ) {
        entry.control.destroy();
        entries.delete(el);
      }
    for (const el of live)
      if (!entries.has(el))
        entries.set(el, {
          static: el.hasAttribute('data-glass-static'),
          control: attachDOM(el, options, onMove && (() => onMove(el))),
        });
    onSync?.(entries);
  }
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-glass', 'data-glass-static', 'class', 'id'],
  });
  return {
    mode: 'css',
    measure: sync,
    refresh: sync,
    update(values) {
      Object.assign(options, values);
      for (const { control } of entries.values()) control.update(values);
    },
    destroy() {
      observer.disconnect();
      for (const { control } of entries.values()) control.destroy();
      entries.clear();
    },
  };
}
