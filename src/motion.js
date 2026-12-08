// Exact damped harmonic response for a temporarily constant target. Stable at
// different refresh rates, including after an interrupted animation.
export class Spring {
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  snap(x) {
    this.x = x;
    this.v = 0;
    return x;
  }
  step(target, dt, hz = 5, damping = 0.72) {
    const w = 2 * Math.PI * hz,
      z = Math.min(0.999, Math.max(0.01, damping));
    const wd = w * Math.sqrt(1 - z * z),
      decay = Math.exp(-z * w * dt);
    const c = Math.cos(wd * dt),
      s = Math.sin(wd * dt) / wd;
    const d = this.x - target,
      v = this.v;
    this.x = target + decay * (d * c + (v + z * w * d) * s);
    this.v = decay * (v * c - (z * w * v + w * w * d) * s);
    if (Math.abs(this.x - target) < 0.0006 && Math.abs(this.v) < 0.012)
      this.snap(target);
    return this.x;
  }
}
export function bodyMotion() {
  return Object.fromEntries(
    ['x', 'y', 'w', 'h', 'r', 'sx', 'sy', 'dx', 'dy'].map((k) => [
      k,
      new Spring(),
    ]),
  );
}

// Dynamic UIKit flex uses the long dimension for spring interpolation and
// the short dimension for lift points and deformation sensitivity. Below
// 120 pt on the long side the compact variant inherits the small springs.
const fraction = (size) => Math.min(1, Math.max(0, (size - 44) / 116));
export function scaleSpring(size, tracking) {
  const t = size < 120 ? 0 : fraction(size);
  return [
    1 / (tracking ? 0.262 + 0.052 * t : 0.4 - 0.04 * t),
    tracking ? 0.625 : 0.375 + 0.225 * t,
  ];
}

// Resolve each axis in the original bounds. Travel inside the control
// contributes a quarter of the strain of travel beyond its edge.
export function flexTarget(
  dx,
  dy,
  width,
  height = width,
  startX = width / 2,
  startY = height / 2,
) {
  const long = Math.max(width, height, 1);
  const small = long < 120;
  const t = small ? 0 : fraction(Math.min(width, height));
  const threshold = small ? 2000 : 6000 + 18000 * t;
  function strain(delta, origin, span) {
    const inside =
      Math.min(span, Math.max(0, origin + delta)) -
      Math.min(span, Math.max(0, origin));
    // Guard pathological off-window events from inverting the web matrix.
    return Math.min(
      0.45,
      (Math.abs(delta) - 0.75 * Math.abs(inside)) / threshold,
    );
  }
  const x = strain(dx, startX, width),
    y = strain(dy, startY, height);
  return {
    x: Math.sign(dx) * width * x,
    y: Math.sign(dy) * height * y,
    lift: (16 - 12 * t) / long,
    xx: x - y,
    xy: 0,
    glow: (1 - 0.8 * t) * Math.exp(-Math.max(0, Math.hypot(dx, dy) - 50) / 18),
  };
}

// One spring family drives the four presentation values. Translation is
// composed in scaled coordinates, as in CATransform3DTranslate after scale.
export function flexPose(m, target, size, held, step) {
  const [hz, z] = scaleSpring(size, held);
  const animate = (s, v) => step(s, held ? v : 0, hz, z);
  const xx = 1 + animate(m.sx, target.lift + target.xx);
  const yy = 1 + animate(m.sy, target.lift - target.xx);
  return {
    xx,
    xy: 0,
    yy,
    px: xx * animate(m.dx, target.x),
    py: yy * animate(m.dy, target.y),
  };
}

// A host can advance DOM transforms immediately before issuing its GL draw.
// This avoids a one-frame gap between an icon and the refracting surface.
export function flexQueue(wake) {
  const pending = new Set();
  return {
    request(fn) {
      pending.add(fn);
      wake();
      return fn;
    },
    cancel(fn) {
      pending.delete(fn);
    },
    flush(now) {
      if (!pending.size) return;
      const batch = Array.from(pending);
      pending.clear();
      for (const tick of batch) tick(now);
    },
  };
}

// A small pointer lift independent of touch tracking. Compose it into the
// same pose as the lens, so the hit target, glyph and glass stay aligned.
export function pointerLift(el, wake, signal) {
  const level = new Spring(),
    x = new Spring(),
    y = new Spring();
  let box,
    over = false,
    u = 0,
    v = 0,
    shown = false;
  const leave = () => {
    if (!over) return;
    over = false;
    wake();
  };
  function move(e) {
    if (
      e.pointerType !== 'mouse' ||
      e.buttons ||
      el.disabled ||
      el.hasAttribute('data-glass-no-hover')
    )
      return leave();
    if (!over) box = el.getBoundingClientRect();
    const norm = (t) => Math.max(-1, Math.min(1, t * 2 - 1));
    u = norm((e.clientX - box.left) / Math.max(1, box.width));
    v = norm((e.clientY - box.top) / Math.max(1, box.height));
    over = true;
    wake();
  }
  const on = (target, event, fn) =>
    target.addEventListener(event, fn, { passive: true, signal });
  for (const event of ['pointerenter', 'pointermove', 'pointerup'])
    on(el, event, move);
  for (const event of ['pointerleave', 'pointercancel', 'pointerdown'])
    on(el, event, leave);
  on(window, 'blur', leave);
  on(document, 'visibilitychange', leave);
  const clear = () => {
    if (!shown) return;
    el.classList.remove('glass-lifting');
    for (const k of ['--rg-x', '--rg-y', '--rg-lift'])
      el.style.removeProperty(k);
    shown = false;
  };
  signal?.addEventListener('abort', clear, { once: true });
  return (pose, dt, blocked) => {
    if (!over && !shown) return false;
    const active = over && !blocked;
    const step = (s, t) => s.step(t, dt, 5.5, 0.84);
    const a = step(level, active ? 1 : 0),
      dx = step(x, active ? u : 0),
      dy = step(y, active ? v : 0);
    if (!a && !active) {
      x.snap(0);
      y.snap(0);
      clear();
      return false;
    }
    const scale =
      1 + a * Math.min(0.055, 3 / Math.max(1, box.width, box.height));
    pose.xx *= scale;
    pose.yy *= scale;
    pose.px += dx * 1.35;
    pose.py += dy * 1.35 - a * 0.8;
    if (!shown) el.classList.add('glass-lifting');
    shown = true;
    const set = (k, n, suffix = '') => {
      const value = n.toFixed(3) + suffix;
      if (el.style.getPropertyValue(k) !== value)
        el.style.setProperty(k, value);
    };
    set('--rg-lift', a);
    set('--rg-x', 50 + dx * 38, '%');
    set('--rg-y', 28 + dy * 24, '%');
    return !!(
      level.v ||
      x.v ||
      y.v ||
      a !== +active ||
      dx !== (active ? u : 0) ||
      dy !== (active ? v : 0)
    );
  };
}

// Reusable anchored feedback for ordinary HTML controls. Leaves the native
// click, focus and keyboard machinery intact. A pull beyond the control cancels
// activation. The same geometry can drive a shader via the onFrame callback.
export function bindFlex(
  el,
  onFrame,
  clock = {
    request: (fn) => requestAnimationFrame(fn),
    cancel: (id) => cancelAnimationFrame(id),
  },
  hover = true,
) {
  const abort = new AbortController(),
    m = bodyMotion(),
    motion = matchMedia('(prefers-reduced-motion: reduce)');
  let raf = 0,
    last = 0,
    id = null,
    x = 0,
    y = 0,
    rect,
    pose = { xx: 1, yy: 1, px: 0, py: 0 },
    dx = 0,
    dy = 0,
    cancel = false,
    down = false,
    pending = false;
  const on = (target, type, fn, capture = false) =>
    target.addEventListener(type, fn, { capture, signal: abort.signal });
  const wake = () => {
    if (!raf) raf = clock.request(tick);
  };
  const savedTransform = el.style.getPropertyValue('transform');
  const hadFlex = el.classList.contains('flexible');
  const lift = hover
    ? pointerLift(
        el,
        () => {
          if (!rect) rect = el.getBoundingClientRect();
          wake();
        },
        abort.signal,
      )
    : null;
  function tick(now) {
    raf = 0;
    // The closed-form spring remains stable across missed frames. Clipping
    // each step to 40 ms stretched the rebound on busy or low-rate devices.
    const dt = last ? Math.max(0, (now - last) / 1000) : 1 / 60;
    last = now;
    const tracking = down || pending;
    pending = false;
    const target = flexTarget(
      dx,
      dy,
      rect.width,
      rect.height,
      x - rect.left,
      y - rect.top,
    );
    let moving = false;
    pose = flexPose(
      m,
      target,
      Math.max(rect.width, rect.height),
      tracking,
      (s, v, hz, z) => {
        const next = motion.matches ? s.snap(0) : s.step(v, dt, hz, z);
        moving ||= !!s.v || (!motion.matches && next !== v);
        return next;
      },
    );
    if (lift?.(pose, dt, tracking || motion.matches)) moving = true;
    const { px, py, xx, xy, yy } = pose;
    el.style.transform = 'matrix(' + [xx, xy, xy, yy, px, py].join(',') + ')';
    el.style.setProperty('--glow', down ? target.glow : 0);
    el.style.setProperty('--gx', x + dx - rect.left - px + 'px');
    el.style.setProperty('--gy', y + dy - rect.top - py + 'px');
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
    onFrame?.({
      ...pose,
      down,
      tracking,
      rect,
      glow: tracking ? target.glow : 0,
      contact: [
        clamp(x + dx, rect.left, rect.right) + px,
        clamp(y + dy, rect.top, rect.bottom) + py,
      ],
    });
    if (moving || (tracking && !down)) wake();
    else {
      last = 0;
      if (!down && xx === 1 && yy === 1 && !px && !py)
        el.style.removeProperty('transform');
    }
  }
  function begin(e) {
    if (id !== null || e.button !== 0 || el.disabled) return;
    pending = true;
    const box = el.getBoundingClientRect();
    const width = box.width / pose.xx,
      height = box.height / pose.yy;
    rect = new DOMRect(
      box.left + (box.width - width) / 2 - pose.px,
      box.top + (box.height - height) / 2 - pose.py,
      width,
      height,
    );
    id = e.pointerId;
    x = e.clientX;
    y = e.clientY;
    dx = dy = 0;
    down = true;
    cancel = false;
    el.setPointerCapture(id);
    wake();
  }
  function end(e) {
    if (!down || (e.pointerId != null && e.pointerId !== id)) return;
    id = null;
    down = false;
    // Do not apply a whole idle frame of return before the release occurred.
    if (!pending) last = performance.now();
    wake();
  }
  on(el, 'pointerdown', begin);
  on(el, 'pointermove', (e) => {
    if (e.pointerId !== id) return;
    pending = true;
    dx = e.clientX - x;
    dy = e.clientY - y;
    cancel =
      e.clientX < rect.left - 12 ||
      e.clientX > rect.right + 12 ||
      e.clientY < rect.top - 12 ||
      e.clientY > rect.bottom + 12;
    wake();
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    on(el, name, end);
  on(window, 'blur', end);
  on(document, 'visibilitychange', end);
  on(
    el,
    'click',
    (e) => {
      if (cancel && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      cancel = false;
    },
    true,
  );
  el.classList.add('flexible');
  return () => {
    abort.abort();
    clock.cancel(raf);
    if (!hadFlex) el.classList.remove('flexible');
    for (const k of ['transform', '--gx', '--gy', '--glow', '--ink-scale'])
      el.style.removeProperty(k);
    if (savedTransform) el.style.setProperty('transform', savedTransform);
  };
}

// The 63 pt switch has centers at 20.5 and 42.5. Beyond either stop,
// UIKit uses a saturating curve with a 12 pt travel limit and 0.55 gain.
export function switchTravel(start, dx) {
  const x = 22 * start + dx;
  const stop = Math.max(0, Math.min(22, x));
  const excess = x - stop;
  return (stop + (0.55 * excess) / (1 + (0.55 * Math.abs(excess)) / 12)) / 22;
}

// A thumb drag starts after the native pan threshold. UIKit measures the
// remaining translation against the entire track, including its end caps.
export function rangeValue(start, dx, width) {
  const delta = Math.sign(dx) * Math.max(0, Math.abs(dx) - 10);
  return Math.min(1, Math.max(0, start + delta / Math.max(1, width)));
}

// The track previews the opposite state once the drag enters the outer
// quarter of the well. Keep that preview through the middle on reversal.
// The committed value and ordinary short drags are resolved on release.
export function switchPreview(previous, initial, dx) {
  const x = (initial ? 11 : -11) + dx;
  return x >= 15.75 ? 1 : x <= -15.75 ? 0 : previous;
}

// UIKitCore's switch settings specify mass, stiffness and damping.
// Convert those coefficients to the frequency and damping ratio used by Spring.
function physicalSpring(mass, stiffness, damping) {
  return [
    Math.sqrt(stiffness / mass) / (2 * Math.PI),
    damping / (2 * Math.sqrt(mass * stiffness)),
  ];
}
const touchDown = physicalSpring(1.2, 300, 30),
  touchUp = physicalSpring(1, 350, 26);
export function switchSpring(pressed) {
  return pressed ? touchDown : touchUp;
}
