'use strict';
/**
 * KR-8 core: a small kernel-style simulation engine.
 *
 * The programming model mirrors GPU kernels at CPU scale: state lives in
 * flat typed arrays, a kernel function describes what happens to ONE element
 * (addressed by its thread id), and launch() runs that kernel across every
 * element. Simulations are deterministic for a given seed.
 */

const KINDS = {
  'gravity-well': 'Particles attracted to a fixed centre, softened so close passes stay finite.',
  bounce: 'Particles under gravity bouncing inside a box with restitution and drag.',
  flock: 'Boids: separation, alignment and cohesion via a spatial hash grid.',
  nbody: 'Mutual gravitation between every pair (direct O(n^2), softened).',
  cloth: 'Spring-mass cloth grid integrated with Verlet steps, top row pinned.',
  wave: '2D wave equation on a grid, dropped pebbles radiate outward.',
  heat: '2D heat diffusion on a grid with fixed hot/cold sources.',
};

function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Run `kernel(tid)` for tid in [0, dim). Returns launch statistics. */
function launch(dim, kernel) {
  if (!Number.isInteger(dim) || dim < 0) throw new Error('launch dim must be a non-negative integer');
  if (typeof kernel !== 'function') throw new Error('launch kernel must be a function');
  const started = process.hrtime.bigint();
  for (let tid = 0; tid < dim; tid++) kernel(tid);
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  return { dim, elapsedMs };
}

function validateSpec(spec) {
  const errors = [];
  if (!spec || typeof spec !== 'object') return ['spec must be an object'];
  if (!KINDS[spec.kind]) errors.push(`kind must be one of: ${Object.keys(KINDS).join(', ')}`);
  const count = spec.count ?? 500;
  const steps = spec.steps ?? 200;
  const dt = spec.dt ?? 0.016;
  if (!Number.isInteger(count) || count < 1 || count > 200000) errors.push('count must be an integer in 1..200000');
  if (spec.kind === 'nbody' && count > 2000) errors.push('nbody count is capped at 2000 (direct O(n^2) summation)');
  if ((spec.kind === 'wave' || spec.kind === 'heat') && count > 256) errors.push(`${spec.kind} count is the grid side, capped at 256`);
  if (!Number.isInteger(steps) || steps < 1 || steps > 100000) errors.push('steps must be an integer in 1..100000');
  if (!(dt > 0) || dt > 1) errors.push('dt must be in (0, 1]');
  if (spec.seed !== undefined && !Number.isInteger(spec.seed)) errors.push('seed must be an integer');
  const p = spec.params || {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`params.${k} must be a finite number`);
  }
  if (p.restitution !== undefined && (p.restitution < 0 || p.restitution > 1)) errors.push('params.restitution must be in 0..1');
  if (p.drag !== undefined && (p.drag < 0 || p.drag >= 1)) errors.push('params.drag must be in [0, 1)');
  return errors;
}

function diagnostics(pos, vel, count) {
  let kinetic = 0, px = 0, py = 0, maxSpeed = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = pos[i * 2], y = pos[i * 2 + 1];
    const vx = vel[i * 2], vy = vel[i * 2 + 1];
    const s2 = vx * vx + vy * vy;
    kinetic += 0.5 * s2; px += vx; py += vy;
    if (s2 > maxSpeed * maxSpeed) maxSpeed = Math.sqrt(s2);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const r = (n) => Math.round(n * 1e6) / 1e6;
  return {
    kineticEnergy: r(kinetic),
    momentum: [r(px), r(py)],
    maxSpeed: r(maxSpeed),
    bounds: { minX: r(minX), maxX: r(maxX), minY: r(minY), maxY: r(maxY) },
  };
}

function snapshot(pos, count, maxPoints) {
  const stride = Math.max(1, Math.ceil(count / maxPoints));
  const pts = [];
  for (let i = 0; i < count; i += stride) {
    pts.push([Math.round(pos[i * 2] * 1e4) / 1e4, Math.round(pos[i * 2 + 1] * 1e4) / 1e4]);
  }
  return pts;
}

function simulateParticles(spec) {
  const { kind } = spec;
  const count = spec.count ?? 500;
  const steps = spec.steps ?? 200;
  const dt = spec.dt ?? 0.016;
  const p = spec.params || {};
  const rand = mulberry32(spec.seed ?? 42);
  const pos = new Float64Array(count * 2);
  const vel = new Float64Array(count * 2);
  const acc = new Float64Array(count * 2);

  // Initial conditions per kind.
  for (let i = 0; i < count; i++) {
    if (kind === 'gravity-well' || kind === 'nbody') {
      const angle = rand() * Math.PI * 2;
      const radius = 0.25 + rand() * 0.7;
      pos[i * 2] = Math.cos(angle) * radius;
      pos[i * 2 + 1] = Math.sin(angle) * radius;
      const speed = kind === 'nbody' ? 0.35 : 0.9 / Math.sqrt(radius + 0.15);
      vel[i * 2] = -Math.sin(angle) * speed * (0.85 + rand() * 0.3);
      vel[i * 2 + 1] = Math.cos(angle) * speed * (0.85 + rand() * 0.3);
    } else {
      pos[i * 2] = rand() * 2 - 1;
      pos[i * 2 + 1] = rand() * 2 - 1;
      vel[i * 2] = (rand() * 2 - 1) * (kind === 'flock' ? 0.6 : 1.2);
      vel[i * 2 + 1] = (rand() * 2 - 1) * (kind === 'flock' ? 0.6 : 1.2);
    }
  }

  const strength = p.strength ?? (kind === 'nbody' ? 0.08 : 1.0);
  const softening = p.softening ?? 0.15;
  const gravity = p.gravity ?? 2.2;
  const restitution = p.restitution ?? 0.82;
  const drag = p.drag ?? (kind === 'bounce' ? 0.001 : 0);
  const perception = p.perception ?? 0.22;

  function computeAccel() {
    acc.fill(0);
    if (kind === 'gravity-well') {
      launch(count, (tid) => {
        const x = pos[tid * 2], y = pos[tid * 2 + 1];
        const d2 = x * x + y * y + softening * softening;
        const s = -strength / (d2 * Math.sqrt(d2));
        acc[tid * 2] = x * s; acc[tid * 2 + 1] = y * s;
      });
    } else if (kind === 'bounce') {
      launch(count, (tid) => { acc[tid * 2 + 1] = -gravity; });
    } else if (kind === 'nbody') {
      launch(count, (tid) => {
        let ax = 0, ay = 0;
        const x = pos[tid * 2], y = pos[tid * 2 + 1];
        for (let j = 0; j < count; j++) {
          if (j === tid) continue;
          const dx = pos[j * 2] - x, dy = pos[j * 2 + 1] - y;
          const d2 = dx * dx + dy * dy + softening * softening;
          const s = strength / (count * d2 * Math.sqrt(d2));
          ax += dx * s; ay += dy * s;
        }
        acc[tid * 2] = ax; acc[tid * 2 + 1] = ay;
      });
    } else if (kind === 'flock') {
      // Spatial hash so neighbour search stays near-linear.
      const cell = perception;
      const grid = new Map();
      for (let i = 0; i < count; i++) {
        const key = `${Math.floor(pos[i * 2] / cell)},${Math.floor(pos[i * 2 + 1] / cell)}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(i);
      }
      launch(count, (tid) => {
        const x = pos[tid * 2], y = pos[tid * 2 + 1];
        const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
        let n = 0, sepX = 0, sepY = 0, aliX = 0, aliY = 0, cohX = 0, cohY = 0;
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (let gy = cy - 1; gy <= cy + 1; gy++) {
            const bucket = grid.get(`${gx},${gy}`);
            if (!bucket) continue;
            for (const j of bucket) {
              if (j === tid) continue;
              const dx = x - pos[j * 2], dy = y - pos[j * 2 + 1];
              const d2 = dx * dx + dy * dy;
              if (d2 > perception * perception || d2 === 0) continue;
              n++;
              sepX += dx / d2; sepY += dy / d2;
              aliX += vel[j * 2]; aliY += vel[j * 2 + 1];
              cohX += pos[j * 2]; cohY += pos[j * 2 + 1];
            }
          }
        }
        let ax = sepX * (p.separation ?? 0.08);
        let ay = sepY * (p.separation ?? 0.08);
        if (n > 0) {
          ax += (aliX / n - vel[tid * 2]) * (p.alignment ?? 1.6);
          ay += (aliY / n - vel[tid * 2 + 1]) * (p.alignment ?? 1.6);
          ax += (cohX / n - x) * (p.cohesion ?? 0.9);
          ay += (cohY / n - y) * (p.cohesion ?? 0.9);
        }
        // Gentle pull back toward the arena so the flock stays in view.
        ax += -x * 0.25; ay += -y * 0.25;
        acc[tid * 2] = ax; acc[tid * 2 + 1] = ay;
      });
    }
  }

  const initial = diagnostics(pos, vel, count);
  const frameEvery = Math.max(1, Math.floor(steps / 40));
  const frames = [snapshot(pos, count, 2000)];
  const started = process.hrtime.bigint();

  for (let step = 1; step <= steps; step++) {
    computeAccel();
    launch(count, (tid) => {
      vel[tid * 2] = (vel[tid * 2] + acc[tid * 2] * dt) * (1 - drag);
      vel[tid * 2 + 1] = (vel[tid * 2 + 1] + acc[tid * 2 + 1] * dt) * (1 - drag);
      if (kind === 'flock') {
        const sp = Math.hypot(vel[tid * 2], vel[tid * 2 + 1]) || 1;
        const target = Math.min(0.85, Math.max(0.35, sp));
        vel[tid * 2] *= target / sp; vel[tid * 2 + 1] *= target / sp;
      }
      pos[tid * 2] += vel[tid * 2] * dt;
      pos[tid * 2 + 1] += vel[tid * 2 + 1] * dt;
      if (kind === 'bounce') {
        for (const axis of [0, 1]) {
          const idx = tid * 2 + axis;
          if (pos[idx] < -1) { pos[idx] = -1; vel[idx] = Math.abs(vel[idx]) * restitution; }
          if (pos[idx] > 1) { pos[idx] = 1; vel[idx] = -Math.abs(vel[idx]) * restitution; }
        }
      }
    });
    if (step % frameEvery === 0 || step === steps) frames.push(snapshot(pos, count, 2000));
  }

  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  return {
    kind, count, steps, dt, seed: spec.seed ?? 42,
    frames,
    initial,
    final: diagnostics(pos, vel, count),
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    elementSteps: count * steps,
    elementStepsPerSecond: Math.round((count * steps) / (elapsedMs / 1000)),
  };
}

function simulateCloth(spec) {
  const side = Math.max(2, Math.round(Math.sqrt(spec.count ?? 400)));
  const count = side * side;
  const steps = spec.steps ?? 200;
  const dt = spec.dt ?? 0.016;
  const p = spec.params || {};
  const gravity = p.gravity ?? 2.4;
  const stiffness = p.stiffness ?? 0.9;
  const spacing = 2 / (side - 1);
  const pos = new Float64Array(count * 2);
  const prev = new Float64Array(count * 2);
  const rand = mulberry32(spec.seed ?? 42);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      pos[i * 2] = -1 + x * spacing;
      pos[i * 2 + 1] = 1 - y * spacing * 0.8;
      prev[i * 2] = pos[i * 2] + (rand() - 0.5) * 0.002;
      prev[i * 2 + 1] = pos[i * 2 + 1];
    }
  }
  const vel = new Float64Array(count * 2);
  const initial = diagnostics(pos, vel, count);
  const frameEvery = Math.max(1, Math.floor(steps / 40));
  const frames = [snapshot(pos, count, 2500)];
  const started = process.hrtime.bigint();
  const constraints = [];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      if (x + 1 < side) constraints.push([i, i + 1, spacing]);
      if (y + 1 < side) constraints.push([i, i + side, spacing * 0.8]);
    }
  }
  for (let step = 1; step <= steps; step++) {
    launch(count, (tid) => {
      if (tid < side) return; // pinned top row
      const x = pos[tid * 2], y = pos[tid * 2 + 1];
      pos[tid * 2] = x + (x - prev[tid * 2]) * 0.995;
      pos[tid * 2 + 1] = y + (y - prev[tid * 2 + 1]) * 0.995 - gravity * dt * dt;
      prev[tid * 2] = x; prev[tid * 2 + 1] = y;
    });
    for (let iter = 0; iter < 3; iter++) {
      for (const [a, b, rest] of constraints) {
        let dx = pos[b * 2] - pos[a * 2];
        let dy = pos[b * 2 + 1] - pos[a * 2 + 1];
        const d = Math.hypot(dx, dy) || 1e-9;
        const diff = ((d - rest) / d) * 0.5 * stiffness;
        dx *= diff; dy *= diff;
        if (a >= side) { pos[a * 2] += dx; pos[a * 2 + 1] += dy; }
        if (b >= side) { pos[b * 2] -= dx; pos[b * 2 + 1] -= dy; }
      }
    }
    if (step % frameEvery === 0 || step === steps) frames.push(snapshot(pos, count, 2500));
  }
  for (let i = 0; i < count; i++) {
    vel[i * 2] = (pos[i * 2] - prev[i * 2]) / dt;
    vel[i * 2 + 1] = (pos[i * 2 + 1] - prev[i * 2 + 1]) / dt;
  }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  return {
    kind: 'cloth', count, side, steps, dt, seed: spec.seed ?? 42, frames,
    initial, final: diagnostics(pos, vel, count),
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    elementSteps: count * steps,
    elementStepsPerSecond: Math.round((count * steps) / (elapsedMs / 1000)),
  };
}

function simulateGrid(spec) {
  const side = spec.count ?? 96;
  const steps = spec.steps ?? 200;
  const p = spec.params || {};
  let cur = new Float64Array(side * side);
  let prev = new Float64Array(side * side);
  let next = new Float64Array(side * side);
  const rand = mulberry32(spec.seed ?? 42);
  const drops = [];
  for (let d = 0; d < 3; d++) {
    drops.push([Math.floor(side * (0.25 + rand() * 0.5)), Math.floor(side * (0.25 + rand() * 0.5))]);
  }
  if (spec.kind === 'wave') {
    for (const [x, y] of drops) cur[y * side + x] = 1;
  } else {
    for (const [x, y] of drops) cur[y * side + x] = 1;
  }
  const damping = p.damping ?? 0.996;
  const diffusion = p.diffusion ?? 0.22;
  const frameEvery = Math.max(1, Math.floor(steps / 40));
  const frames = [];
  const gridFrame = () => {
    const stride = Math.max(1, Math.ceil(side / 64));
    const rows = [];
    for (let y = 0; y < side; y += stride) {
      const row = [];
      for (let x = 0; x < side; x += stride) row.push(Math.round(cur[y * side + x] * 1e4) / 1e4);
      rows.push(row);
    }
    return rows;
  };
  frames.push(gridFrame());
  const started = process.hrtime.bigint();
  for (let step = 1; step <= steps; step++) {
    launch(side * side, (tid) => {
      const x = tid % side, y = Math.floor(tid / side);
      if (x === 0 || y === 0 || x === side - 1 || y === side - 1) { next[tid] = 0; return; }
      const lap = cur[tid - 1] + cur[tid + 1] + cur[tid - side] + cur[tid + side] - 4 * cur[tid];
      if (spec.kind === 'wave') {
        next[tid] = (2 * cur[tid] - prev[tid] + 0.45 * lap) * damping;
      } else {
        next[tid] = cur[tid] + diffusion * lap;
      }
    });
    if (spec.kind === 'heat') {
      for (const [x, y] of drops) next[y * side + x] = 1; // sources stay hot
    }
    const tmp = prev; prev = cur; cur = next; next = tmp;
    if (step % frameEvery === 0 || step === steps) frames.push(gridFrame());
  }
  let sum = 0, max = -Infinity, min = Infinity;
  for (const v of cur) { sum += v; if (v > max) max = v; if (v < min) min = v; }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  return {
    kind: spec.kind, count: side, side, steps, dt: spec.dt ?? 0.016, seed: spec.seed ?? 42,
    frames,
    final: {
      mean: Math.round((sum / cur.length) * 1e6) / 1e6,
      max: Math.round(max * 1e6) / 1e6,
      min: Math.round(min * 1e6) / 1e6,
    },
    elapsedMs: Math.round(elapsedMs * 100) / 100,
    elementSteps: side * side * steps,
    elementStepsPerSecond: Math.round((side * side * steps) / (elapsedMs / 1000)),
  };
}

function simulate(spec) {
  const errors = validateSpec(spec);
  if (errors.length) throw new Error(errors.join('; '));
  if (spec.kind === 'cloth') return simulateCloth(spec);
  if (spec.kind === 'wave' || spec.kind === 'heat') return simulateGrid(spec);
  return simulateParticles(spec);
}

function benchmark(kind = 'gravity-well', sizes = [1000, 10000, 50000]) {
  return sizes.map((count) => {
    const r = simulate({ kind, count, steps: 60, seed: 7 });
    return {
      kind, count, steps: 60,
      elapsedMs: r.elapsedMs,
      elementStepsPerSecond: r.elementStepsPerSecond,
    };
  });
}

function frameToCSV(frame) {
  const lines = ['x,y'];
  for (const [x, y] of frame) lines.push(`${x},${y}`);
  return lines.join('\n') + '\n';
}

function frameToSVG(frame, { size = 640, title = 'KR-8 frame' } = {}) {
  const half = size / 2;
  const circles = frame.map(([x, y]) => {
    const cx = (half + x * half * 0.95).toFixed(1);
    const cy = (half - y * half * 0.95).toFixed(1);
    return `<circle cx="${cx}" cy="${cy}" r="2" fill="#7dd3fc" fill-opacity="0.8"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><title>${title}</title><rect width="${size}" height="${size}" fill="#0b1020"/>${circles}</svg>\n`;
}

function summaryMarkdown(result) {
  const lines = [
    `# KR-8 simulation: ${result.kind}`,
    '',
    `- Elements: ${result.count}`,
    `- Steps: ${result.steps} (dt ${result.dt}, seed ${result.seed})`,
    `- Element-steps: ${result.elementSteps.toLocaleString('en-US')} in ${result.elapsedMs} ms (${result.elementStepsPerSecond.toLocaleString('en-US')}/s)`,
  ];
  if (result.final.kineticEnergy !== undefined) {
    lines.push(`- Kinetic energy: ${result.initial.kineticEnergy} -> ${result.final.kineticEnergy}`);
    lines.push(`- Max speed: ${result.final.maxSpeed}`);
    lines.push(`- Bounds: x [${result.final.bounds.minX}, ${result.final.bounds.maxX}], y [${result.final.bounds.minY}, ${result.final.bounds.maxY}]`);
  } else {
    lines.push(`- Field mean/max/min: ${result.final.mean} / ${result.final.max} / ${result.final.min}`);
  }
  return lines.join('\n') + '\n';
}

module.exports = {
  KINDS, mulberry32, launch, validateSpec, simulate, benchmark,
  frameToCSV, frameToSVG, summaryMarkdown,
};
