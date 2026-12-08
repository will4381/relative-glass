import test from 'node:test';
import assert from 'node:assert/strict';
import { Glass } from '../src/glass.js';
import { instrument, measure } from './submissions.js';
const one = [[110, 110, 44, 44, 22]],
  pair = [...one, [160, 110, 44, 44, 22]];
test('240 moving frames update the box and switch once from button geometry to capsule geometry', () => {
  assert.deepEqual(measure(Glass), {
    frames: 240,
    draws: 240,
    clears: 240,
    uniformCalls: 242,
    uniformBytes: 3860,
    textureUploads: 0,
  });
});
test('idle scene is silent, mutable colors and growing shape arrays reach the program', () => {
  const tint = [1, 0, 0, 0.5];
  const { draw, calls, uniforms, engine } = instrument(Glass, { tint });
  draw(one);
  calls.length = 0;
  draw(one);
  assert.equal(calls.length, 0);
  tint[1] = 0.6;
  draw(one);
  assert.deepEqual(uniforms.get('tint'), tint);
  draw(pair);
  assert.equal(uniforms.get('boxes').length, 8);
  draw(one);
  draw(pair);
  assert.deepEqual(uniforms.get('radii'), [22, 22]);
  engine.tracks = [
    { rail: [110, 110, 30, 3], knob: [113, 110, 1, 0], color: [1, 1, 1, 1] },
  ];
  draw(pair);
  engine.tracks[0].knob[0] = 115;
  draw(pair);
  assert.equal(uniforms.get('knobs')[0], 115);
});
test('context restore repopulates the program and texture even for an unchanged scene', () => {
  const { draw, events, uniforms, engine } = instrument(Glass);
  draw(one);
  uniforms.clear();
  events.webglcontextlost({ preventDefault() {} });
  assert.equal(engine.ready, false);
  events.webglcontextrestored();
  draw(one);
  assert.equal(engine.uploads, 2);
  assert.deepEqual(uniforms.get('boxes'), [110, 110, 22, 22]);
});
test('parallel linking polls completion, uploads the newest source once, and cancels on teardown', (t) => {
  let task,
    complete = false,
    linkReads = 0;
  globalThis.requestAnimationFrame = (f) => {
    task = f;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    task = null;
  };
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const create = () =>
    instrument(
      Glass,
      { deferCompile: true },
      {
        getExtension: () => ({ COMPLETION_STATUS_KHR: 3 }),
        getProgramParameter: (_, key) => {
          if (key === 3) return complete;
          if (key === 2) linkReads++;
          return key === 1 ? 0 : true;
        },
      },
    );
  const { engine } = create();
  const states = [];
  engine.onstate = (v) => states.push(v);
  task();
  assert.equal(linkReads, 0);
  assert.equal(engine.ready, false);
  engine.upload({ width: 120, height: 70 });
  assert.equal(engine.uploads, 0);
  complete = true;
  task();
  assert.equal(engine.iw, 120);
  assert.equal(engine.uploads, 1);
  assert.deepEqual(states, [true]);
  complete = false;
  create().engine.destroy();
  assert.equal(task, null);
});
test('moving through overlapping shadow footprints clears each affected old layer once', () => {
  const { draw, calls } = instrument(Glass);
  // Independent groups with overlapping shadow pads on large controls.
  const a = [115, 130, 180, 180, 90],
    b = [360, 130, 180, 180, 90],
    c = [605, 130, 180, 180, 90];
  draw([a, b, c]);
  calls.length = 0;
  draw([[118, ...a.slice(1)], b, c]);
  assert.equal(calls.filter((v) => v.op === 'clear').length, 3);
  assert.equal(calls.filter((v) => v.op === 'drawArrays').length, 3);
  calls.length = 0;
  draw([b, c]);
  assert.equal(calls.filter((v) => v.op === 'clear').length, 3);
  assert.equal(calls.filter((v) => v.op === 'drawArrays').length, 2);
});
test('independent button clips transparent padding and clears its old footprint', () => {
  const { engine, calls } = instrument(Glass);
  engine.draw(one, [0, 0, 800, 400]);
  assert.equal(engine.pixels, 150 * 150 * 4);
  assert.equal(calls.filter((v) => v.op === 'clear').length, 1);
  const clip = calls.find((v) => v.op === 'scissor');
  assert.deepEqual(clip.args, [42, 42, 300, 300]);
  const before = engine.pixels;
  engine.draw([[330, 200, 44, 44, 22, 1, 0.2, 1]], [0, 0, 800, 400]);
  assert.equal(
    engine.pixels - before,
    engine.canvas.width * engine.canvas.height,
  );
});

test('a 21-surface neighborhood covers each backing pixel once, including fractional scale', () => {
  const boxes = [],
    counts = [];
  const { engine, uniforms } = instrument(
    Glass,
    { dpr: 1.37, retain: true, joinWidth: 0 },
    {
      scissor: (...rect) => boxes.push(rect),
      drawArrays: () => counts.push(uniforms.get('count')[0]),
    },
  );
  const shapes = Array.from({ length: 21 }, (_, i) => [
    73 + (i % 3) * 128,
    125 + Math.floor(i / 3) * 98,
    106,
    68,
    34,
  ]);
  const draw = () => engine.drawScene(shapes, [0, 0, 402, 874], 402, 874);
  draw();
  assert.ok(counts.length > 1 && counts.every((n) => n <= 16));
  const left = Math.min(...boxes.map((b) => b[0])),
    right = Math.max(...boxes.map((b) => b[0] + b[2]));
  const bottom = Math.min(...boxes.map((b) => b[1])),
    top = Math.max(...boxes.map((b) => b[1] + b[3]));
  assert.equal(
    boxes.reduce((s, b) => s + b[2] * b[3], 0),
    (right - left) * (top - bottom),
  );
  for (let i = 0; i < boxes.length; i++) {
    const [x, y, w, h] = boxes[i];
    for (const [a, b, c, d] of boxes.slice(i + 1))
      assert.ok(x + w <= a || a + c <= x || y + h <= b || b + d <= y);
  }
  const before = engine.draws;
  draw();
  assert.equal(engine.draws, before);
  shapes[0][0] += 1;
  draw();
  assert.ok(engine.draws > before);
});

test('shared optical size changes the material independently of the silhouette', () => {
  const { draw, calls, uniforms } = instrument(Glass);
  const shapes = pair.map((s) => s.slice());
  draw(shapes);
  assert.deepEqual(
    uniforms.get('bounds').filter((_, i) => i % 4 === 3),
    [44, 44],
  );
  const boxes = [...uniforms.get('boxes')];
  shapes[0][10] = 68;
  draw(shapes);
  assert.deepEqual(
    uniforms.get('bounds').filter((_, i) => i % 4 === 3),
    [68, 44],
  );
  assert.deepEqual(uniforms.get('boxes'), boxes);
  calls.length = 0;
  draw(shapes);
  assert.equal(calls.length, 0);
});
