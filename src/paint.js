// WebKit cannot reliably displace a composited HTML scroller via SVG.
// Repaint the small area sampled by the lenses into a local WebGL texture.
// Never serialize the page, fetch resources, or read editable fields.
const excluded =
  /^(INPUT|SELECT|TEXTAREA|IFRAME|OBJECT|EMBED|SCRIPT|STYLE|NOSCRIPT)$/;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const intersects = (a, b) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export function crop(controls, width, height) {
  let l = width,
    t = height,
    r = 0,
    b = 0;
  for (const el of controls) {
    const box = el.getBoundingClientRect();
    if (
      !box.width ||
      !box.height ||
      !intersects(box, { left: 0, top: 0, right: width, bottom: height })
    )
      continue;
    l = Math.min(l, box.left);
    t = Math.min(t, box.top);
    r = Math.max(r, box.right);
    b = Math.max(b, box.bottom);
  }
  if (r <= l || b <= t) return null;
  // Include the maximum pull, optical travel and blur around a resting lens.
  const left = Math.max(0, Math.floor(l - 96)),
    top = Math.max(0, Math.floor(t - 96));
  return {
    left,
    top,
    right: Math.min(width, Math.ceil(r + 96)),
    bottom: Math.min(height, Math.ceil(b + 96)),
  };
}

// Split computed CSS colors without splitting rgb() or color() arguments.
export function gradient(ctx, css, w, h) {
  if (!css.startsWith('linear-gradient(')) return null;
  const parts = css
    .slice(16, -1)
    .split(/,(?![^()]*\))/)
    .map((s) => s.trim());
  const degrees = parts[0].endsWith('deg') ? parseFloat(parts.shift()) : 180;
  const a = (degrees * Math.PI) / 180,
    x = Math.sin(a),
    y = -Math.cos(a);
  const length = Math.abs(x * w) + Math.abs(y * h);
  const g = ctx.createLinearGradient(
    (w - x * length) / 2,
    (h - y * length) / 2,
    (w + x * length) / 2,
    (h + y * length) / 2,
  );
  const stops = parts.map((s) => {
    const m = s.match(/\s+(-?[\d.]+)(%|px)$/);
    return m
      ? [s.slice(0, m.index), Number(m[1]) / (m[2] === '%' ? 100 : length)]
      : [s, null];
  });
  stops[0][1] ??= 0;
  stops[stops.length - 1][1] ??= 1;
  for (let i = 0; i < stops.length; i++) {
    if (stops[i][1] == null) {
      let j = i + 1;
      while (stops[j][1] == null) j++;
      const prev = stops[i - 1][1];
      stops[i][1] = prev + (stops[j][1] - prev) / (j - i + 1);
    }
    g.addColorStop(clamp(stops[i][1], 0, 1), stops[i][0]);
  }
  return g;
}

function box(ctx, style, w, h) {
  const r = style.borderTopLeftRadius;
  const radius =
    (parseFloat(r) || 0) * (r.includes('%') ? Math.min(w, h) / 100 : 1);
  ctx.beginPath();
  if (radius && ctx.roundRect) ctx.roundRect(0, 0, w, h, radius);
  else ctx.rect(0, 0, w, h);
  ctx.fillStyle = style.backgroundColor;
  ctx.fill();
  if (style.backgroundImage !== 'none') {
    const paint = gradient(ctx, style.backgroundImage, w, h);
    if (!paint) throw Error('Unsupported background');
    ctx.fillStyle = paint;
    ctx.fill();
  }
  if (style.overflowX !== 'visible' || style.overflowY !== 'visible')
    ctx.clip();
  for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
    const n = parseFloat(style['border' + side + 'Width']);
    if (!n) continue;
    ctx.fillStyle = style['border' + side + 'Color'];
    if (side === 'Top' || side === 'Bottom')
      ctx.fillRect(0, side === 'Top' ? 0 : h - n, w, n);
    else ctx.fillRect(side === 'Left' ? 0 : w - n, 0, n, h);
  }
}

function media(ctx, el, style, w, h) {
  const iw = el.naturalWidth || el.videoWidth || el.width,
    ih = el.naturalHeight || el.videoHeight || el.height;
  if (!iw || !ih) return;
  ctx.save();
  ctx.clip();
  const fit = style.objectFit;
  if (fit === 'contain' || fit === 'cover') {
    const scale = (fit === 'cover' ? Math.max : Math.min)(w / iw, h / ih);
    ctx.drawImage(
      el,
      (w - iw * scale) / 2,
      (h - ih * scale) / 2,
      iw * scale,
      ih * scale,
    );
  } else ctx.drawImage(el, 0, 0, w, h);
  ctx.restore();
}

// Layout supplies line breaks and glyph run positions. Fit the canvas run
// to its measured line width, including the page's tracking and transforms.
function text(ctx, node, s, m, area, range, transform) {
  if (!node.data.trim()) return;
  ctx.font = [s.fontStyle, s.fontWeight, s.fontSize, s.fontFamily].join(' ');
  ctx.fillStyle = s.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.direction = s.direction;
  if ('letterSpacing' in ctx)
    ctx.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing;
  let start = 0;
  while (start < node.length) {
    range.setStart(node, start);
    range.setEnd(node, node.length);
    let end = node.length;
    if (range.getClientRects().length > 1) {
      let low = start + 1,
        high = end;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        range.setEnd(node, mid);
        if (range.getClientRects().length > 1) high = mid - 1;
        else low = mid;
      }
      end = low;
      range.setEnd(node, end);
    }
    const rect = range.getBoundingClientRect();
    let value = node.data.slice(start, end);
    start = end;
    if (!intersects(rect, area) || !value.trim()) continue;
    if (s.whiteSpace === 'normal' || s.whiteSpace === 'nowrap')
      value = value.replace(/\s+/g, ' ');
    if (s.textTransform === 'uppercase') value = value.toUpperCase();
    if (s.textTransform === 'lowercase') value = value.toLowerCase();
    const a = Math.abs(m.a),
      b = Math.abs(m.b),
      c = Math.abs(m.c),
      d = Math.abs(m.d),
      det = a * d - b * c;
    const width =
      Math.abs(det) > 0.01 ? (rect.width * d - rect.height * c) / det : 0;
    const measured = ctx.measureText(value).width;
    transform(m, rect);
    if (width > 0 && measured > 0) ctx.scale(width / measured, 1);
    ctx.fillText(value, 0, 0);
  }
}

export function paint(canvas, page, controls) {
  const area = crop(controls, innerWidth, innerHeight);
  if (!area) return null;
  const { left, top, right, bottom } = area,
    w = right - left,
    h = bottom - top;
  const scale = Math.min(
    devicePixelRatio || 1,
    1.5,
    Math.sqrt(1500000 / (w * h)),
    4096 / Math.max(w, h),
  );
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d'),
    range = document.createRange();
  const sx = width / w,
    sy = height / h;
  ctx.resetTransform();
  ctx.clearRect(0, 0, width, height);
  function transform(m, r) {
    ctx.setTransform(
      sx * m.a,
      sy * m.b,
      sx * m.c,
      sy * m.d,
      sx * (r.left + r.width / 2 - left),
      sy * (r.top + r.height / 2 - top),
    );
  }
  let visited = 0;
  function visit(el, parent) {
    if (
      excluded.test(el.tagName) ||
      el.isContentEditable ||
      el.hasAttribute('data-glass-private')
    )
      return;
    if (++visited > 2500) throw Error('Layer too complex');
    const r = el.getBoundingClientRect();
    if (!intersects(r, area)) return;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.opacity === '0') return;
    const m =
      s.transform === 'none'
        ? parent
        : parent.multiply(new DOMMatrix(s.transform));
    const ew = el.offsetWidth,
      eh = el.offsetHeight;
    if (!m.is2D || !ew || !eh) throw Error('Unsupported layer geometry');
    ctx.save();
    try {
      ctx.globalAlpha *= Number(s.opacity);
      transform(m, r);
      ctx.translate(-ew / 2, -eh / 2);
      box(ctx, s, ew, eh);
      if (/^(IMG|CANVAS|VIDEO)$/.test(el.tagName)) media(ctx, el, s, ew, eh);
      else
        for (const child of el.childNodes) {
          if (child.nodeType === 1) visit(child, m);
          else if (child.nodeType === 3)
            text(ctx, child, s, m, area, range, transform);
        }
    } finally {
      ctx.restore();
    }
  }
  const clear = 'rgba(0, 0, 0, 0)';
  const body = getComputedStyle(document.body).backgroundColor;
  const html = getComputedStyle(document.documentElement).backgroundColor;
  ctx.fillStyle = body !== clear ? body : html !== clear ? html : 'white';
  ctx.fillRect(0, 0, width, height);
  visit(page, new DOMMatrix());
  return [left, top, w, h];
}
