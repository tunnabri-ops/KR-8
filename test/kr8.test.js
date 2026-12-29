'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  KINDS, mulberry32, launch, validateSpec, simulate, benchmark,
  frameToCSV, frameToSVG, summaryMarkdown,
} = require('../src/sim');
const { callTool, TOOLS } = require('../src/mcp');
const { createServer } = require('../src/server');

test('rng is deterministic and in range', () => {
  const a = mulberry32(42); const b = mulberry32(42);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('launch runs the kernel once per element', () => {
  const seen = [];
  const stats = launch(5, (tid) => seen.push(tid));
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  assert.equal(stats.dim, 5);
  assert.throws(() => launch(-1, () => {}));
  assert.throws(() => launch(3, null));
});

test('validateSpec accepts a good spec and rejects bad ones', () => {
  assert.deepEqual(validateSpec({ kind: 'flock', count: 100, steps: 10 }), []);
  assert.ok(validateSpec({ kind: 'nope' }).length > 0);
  assert.ok(validateSpec({ kind: 'nbody', count: 5000 }).some((e) => e.includes('2000')));
  assert.ok(validateSpec({ kind: 'wave', count: 999 }).length > 0);
  assert.ok(validateSpec({ kind: 'bounce', params: { restitution: 2 } }).length > 0);
  assert.ok(validateSpec(null).length > 0);
});

test('every kind simulates and returns frames', () => {
  for (const kind of Object.keys(KINDS)) {
    const count = kind === 'wave' || kind === 'heat' ? 48 : 200;
    const r = simulate({ kind, count, steps: 60, seed: 3 });
    assert.equal(r.kind, kind);
    assert.ok(r.frames.length > 5, kind);
    assert.ok(r.elementSteps > 0);
    assert.ok(Number.isFinite(r.elapsedMs));
  }
});

test('same seed gives identical final diagnostics', () => {
  const a = simulate({ kind: 'gravity-well', count: 300, steps: 80, seed: 9 });
  const b = simulate({ kind: 'gravity-well', count: 300, steps: 80, seed: 9 });
  assert.deepEqual(a.final, b.final);
  assert.deepEqual(a.frames, b.frames);
  const c = simulate({ kind: 'gravity-well', count: 300, steps: 80, seed: 10 });
  assert.notDeepEqual(a.frames, c.frames);
});

test('bounce keeps particles inside the box', () => {
  const r = simulate({ kind: 'bounce', count: 400, steps: 300, seed: 5 });
  assert.ok(r.final.bounds.minX >= -1 && r.final.bounds.maxX <= 1);
  assert.ok(r.final.bounds.minY >= -1 && r.final.bounds.maxY <= 1);
});

test('bounce loses energy with restitution below 1', () => {
  const r = simulate({ kind: 'bounce', count: 300, steps: 600, seed: 5, params: { restitution: 0.5, gravity: 0 } });
  assert.ok(r.final.kineticEnergy < r.initial.kineticEnergy);
});

test('flock speeds stay in the clamped band', () => {
  const r = simulate({ kind: 'flock', count: 250, steps: 120, seed: 2 });
  assert.ok(r.final.maxSpeed <= 0.85 + 1e-9);
  assert.ok(r.final.maxSpeed > 0);
});

test('nbody stays finite', () => {
  const r = simulate({ kind: 'nbody', count: 120, steps: 100, seed: 4 });
  assert.ok(Number.isFinite(r.final.kineticEnergy));
  assert.ok(Number.isFinite(r.final.maxSpeed));
});

test('cloth top row stays pinned', () => {
  const r = simulate({ kind: 'cloth', count: 100, steps: 80, seed: 1 });
  const first = r.frames[r.frames.length - 1].slice(0, r.side);
  for (const [, y] of first) assert.equal(y, 1);
});

test('wave field decays and heat sources stay hot', () => {
  const wave = simulate({ kind: 'wave', count: 64, steps: 200, seed: 6 });
  assert.ok(Math.abs(wave.final.max) <= 1);
  const heat = simulate({ kind: 'heat', count: 64, steps: 200, seed: 6 });
  assert.equal(heat.final.max, 1);
  assert.ok(heat.final.mean > 0);
});

test('benchmark reports throughput', () => {
  const rows = benchmark('gravity-well', [500, 2000]);
  assert.equal(rows.length, 2);
  for (const row of rows) assert.ok(row.elementStepsPerSecond > 0);
});

test('csv and svg exports', () => {
  const r = simulate({ kind: 'gravity-well', count: 50, steps: 20, seed: 1 });
  const frame = r.frames[r.frames.length - 1];
  const csv = frameToCSV(frame);
  assert.ok(csv.startsWith('x,y\n'));
  assert.equal(csv.trim().split('\n').length, frame.length + 1);
  const svg = frameToSVG(frame);
  assert.ok(svg.includes('<svg'));
  assert.equal((svg.match(/<circle/g) || []).length, frame.length);
});

test('summary markdown mentions the essentials', () => {
  const md = summaryMarkdown(simulate({ kind: 'flock', count: 100, steps: 30, seed: 1 }));
  assert.match(md, /KR-8 simulation: flock/);
  assert.match(md, /Kinetic energy/);
  const gridMd = summaryMarkdown(simulate({ kind: 'heat', count: 32, steps: 30, seed: 1 }));
  assert.match(gridMd, /Field mean/);
});

test('mcp tools work', () => {
  assert.equal(TOOLS.length, 4);
  assert.match(callTool('kr8_kinds'), /gravity-well/);
  assert.equal(callTool('kr8_validate', { spec: { kind: 'flock' } }), 'spec is valid');
  assert.match(callTool('kr8_simulate', { kind: 'bounce', count: 100, steps: 30 }), /KR-8 simulation: bounce/);
  assert.throws(() => callTool('nope'));
});

test('server serves health, kinds, simulate and the studio', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    const kinds = await (await fetch(`${base}/api/kinds`)).json();
    assert.ok(kinds.kinds.flock);
    const sim = await (await fetch(`${base}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'gravity-well', count: 200, steps: 40, seed: 1 }),
    })).json();
    assert.equal(sim.kind, 'gravity-well');
    assert.ok(sim.frames.length > 3);
    const bad = await fetch(`${base}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'nope' }),
    });
    assert.equal(bad.status, 400);
    const page = await (await fetch(`${base}/`)).text();
    assert.match(page, /KR-8/);
    const missing = await fetch(`${base}/nope.txt`);
    assert.equal(missing.status, 404);
  } finally {
    server.close();
  }
});
