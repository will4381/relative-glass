// Instrument the real renderer at the WebGL boundary. Counts submitted data,
// not driver traffic or elapsed GPU time. No browser or display is required.
export function instrument(Glass, opts = {}, extra = {}) {
  globalThis.devicePixelRatio = 2;
  const calls = [],
    events = {},
    uniforms = new Map();
  const names =
    'origin extent pixel mapping scale count appearance bounds inverseShape boxes radii depth bend dispersion shine joinWidth press darkness tint light contact railCount railOpacity rails knobs accents'.split(
      ' ',
    );
  const gl = new Proxy(
    {
      ACTIVE_UNIFORMS: 1,
      LINK_STATUS: 2,
      getContextAttributes: () => ({ preserveDrawingBuffer: true }),
      getProgramParameter: (_, key) => (key === 1 ? names.length : true),
      getActiveUniform: (_, i) => ({ name: names[i] }),
      getUniformLocation: (_, name) => name,
      createProgram: () => ({}),
      createTexture: () => ({}),
      getExtension: () => null,
      isContextLost: () => false,
      ...extra,
    },
    {
      get(o, key) {
        if (key in o) return o[key];
        if (key.startsWith('uniform'))
          return (name, ...args) => {
            if (name == null) return;
            let values = args;
            if (key.endsWith('v')) {
              const [v, offset = 0, length = v.length] = args;
              if (offset + length > v.length) throw Error('Uniform overflow');
              values = Array.from(v).slice(offset, offset + length);
            }
            uniforms.set(name, values);
            calls.push({ op: key, name, bytes: values.length * 4 });
          };
        return (...args) => calls.push({ op: key, args });
      },
    },
  );
  const canvas = {
    style: {},
    getContext: () => gl,
    addEventListener: (k, f) => (events[k] = f),
    removeEventListener: (k) => delete events[k],
  };
  const engine = new Glass(canvas, { retain: true, ...opts });
  engine.upload({ width: 800, height: 400 });
  const draw = (shapes) => engine.drawScene(shapes, [0, 0, 800, 400], 800, 400);
  return { engine, draw, calls, events, uniforms };
}
export function measure(Glass, frames = 240) {
  const { engine, draw, calls } = instrument(Glass);
  const scene = (x) => [
    [x, 200, 208, 68, 34],
    [80, 44, 44, 44, 22],
    [720, 356, 44, 44, 22],
  ];
  draw(scene(400));
  calls.length = 0;
  for (let i = 1; i <= frames; i++) draw(scene(400 + 170 * Math.sin(i * 0.05)));
  const count = (op) => calls.filter((c) => c.op === op).length;
  const writes = calls.filter((c) => c.bytes);
  engine.destroy();
  return {
    frames,
    draws: count('drawArrays'),
    clears: count('clear'),
    uniformCalls: writes.length,
    uniformBytes: writes.reduce((sum, c) => sum + c.bytes, 0),
    textureUploads: count('texImage2D'),
  };
}
