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
  mouse = false,
) {
  const long = Math.max(width, height, 1);
  // A mouse click has no finger occluding the control. Keep the press
  // small, resist pulls, and damp the return separately from touch.
  if (mouse) {
    const length = Math.hypot(dx, dy);
    const gain = 2.5 / (42 + length);
    return {
      mouse: true,
      x: dx * gain,
      y: dy * gain,
      lift: Math.min(0.04, 2.5 / long),
      xx: ((Math.abs(dx) - Math.abs(dy)) * gain) / (2 * long),
      glow: 0.22,
    };
  }
  const small = long < 120;
  const t = small ? 0 : fraction(Math.min(width, height));
  const threshold = small ? 2000 : 6000 + 18000 * t;
  function strain(delta, origin, span) {
    const inside =
      Math.min(span, Math.max(0, origin + delta)) -
      Math.min(span, Math.max(0, origin));
    const amount = (Math.abs(delta) - 0.75 * Math.abs(inside)) / threshold;
    // Preserve the measured travel range. Soften unusually long pulls.
    const excess = Math.max(0, amount - 0.06);
    return amount - excess + excess / (1 + excess / 0.055);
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
  const [hz, z] = target.mouse
    ? [held ? 7 : 5.5, 0.84]
    : scaleSpring(size, held);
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

// Hover is only light. It cannot move the hit box, change the distance
// field, or schedule a spring or WebGL frame.
export function pointerHighlight(el, signal) {
  let box;
  const clear = () => {
    if (!box) return;
    box = null;
    el.removeAttribute('data-rg-highlight');
    el.style.removeProperty('--rg-x');
    el.style.removeProperty('--rg-y');
  };
  function move(e) {
    if (
      e.pointerType !== 'mouse' ||
      e.buttons ||
      el.disabled ||
      el.hasAttribute('data-glass-no-hover')
    )
      return clear();
    if (!box) {
      box = el.getBoundingClientRect();
      if (
        e.clientX < box.left ||
        e.clientX > box.right ||
        e.clientY < box.top ||
        e.clientY > box.bottom
      )
        return clear();
      el.setAttribute('data-rg-highlight', '');
    }
    const percent = (p, n) =>
      Math.round(100 * Math.max(0, Math.min(1, p / Math.max(1, n)))) + '%';
    el.style.setProperty('--rg-x', percent(e.clientX - box.left, box.width));
    el.style.setProperty('--rg-y', percent(e.clientY - box.top, box.height));
  }
  const on = (target, type, fn) =>
    target.addEventListener(type, fn, { passive: true, signal });
  for (const event of ['pointerenter', 'pointermove', 'pointerup'])
    on(el, event, move);
  for (const event of ['pointerleave', 'pointercancel', 'pointerdown'])
    on(el, event, clear);
  on(window, 'blur', clear);
  on(document, 'visibilitychange', clear);
  signal?.addEventListener('abort', clear, { once: true });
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
    mouse = false,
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
  if (hover) pointerHighlight(el, abort.signal);
  function tick(now) {
    raf = 0;
    // The closed-form spring remains stable across missed frames. Clipping
    // each step to 40 ms stretched the rebound on busy or low-rate devices.
    const dt = last ? Math.max(0, (now - last) / 1000) : 1 / 60;
    last = now;
    const tracking = (down || pending) && !(mouse && cancel);
    pending = false;
    const target = flexTarget(
      dx,
      dy,
      rect.width,
      rect.height,
      x - rect.left,
      y - rect.top,
      mouse,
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
    const { px, py, xx, xy, yy } = pose;
    el.style.transform = 'matrix(' + [xx, xy, xy, yy, px, py].join(',') + ')';
    el.style.setProperty('--glow', down && tracking ? target.glow : 0);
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
      if (!tracking && xx === 1 && yy === 1 && !px && !py) {
        if (savedTransform) el.style.setProperty('transform', savedTransform);
        else el.style.removeProperty('transform');
      }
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
    mouse = e.pointerType === 'mouse';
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
