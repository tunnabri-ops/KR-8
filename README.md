# KR-8

Kernel-style simulations in plain JavaScript. State lives in flat typed
arrays, a kernel function describes what happens to **one** element, and a
launch runs that kernel across every element — the same programming model
GPU frameworks use, at CPU scale, with zero dependencies and no build step.

Every run is deterministic for a given seed, and every run reports its own
diagnostics: kinetic energy, momentum, max speed, bounds, and how many
element-steps per second your machine actually did.

Inspired by [NVIDIA/warp](https://github.com/NVIDIA/warp).

## Simulation kinds

| Kind | What it does |
|---|---|
| `gravity-well` | Particles orbiting a fixed centre, softened so close passes stay finite |
| `bounce` | Particles under gravity bouncing in a box with restitution and drag |
| `flock` | Boids — separation, alignment, cohesion — neighbour search via a spatial hash grid |
| `nbody` | Mutual gravitation between every pair, direct O(n²) summation, softened |
| `cloth` | Spring-mass cloth grid, Verlet integration, distance constraints, pinned top row |
| `wave` | 2D wave equation on a grid; dropped pebbles radiate outward |
| `heat` | 2D heat diffusion with fixed hot sources |

## Quick start

Requires Node.js 18 or newer. Nothing to install.

```sh
node bin/kr8.js kinds
node bin/kr8.js simulate --kind gravity-well --count 3000 --steps 400
node bin/kr8.js run examples/flock.json
node bin/kr8.js bench
node bin/kr8.js serve          # web studio at http://127.0.0.1:4173
npm test
```

Example output:

```text
# KR-8 simulation: gravity-well

- Elements: 3000
- Steps: 400 (dt 0.016, seed 42)
- Element-steps: 1,200,000 in 57.21 ms (20,975,840/s)
- Kinetic energy: 1784.70981 -> 2726.281972
- Max speed: 2.087466
- Bounds: x [-0.893152, 0.908121], y [-0.905659, 0.904971]
```

## Spec files

A simulation is a small JSON spec, so runs are easy to share and reproduce:

```json
{ "kind": "flock", "count": 600, "steps": 400, "dt": 0.016, "seed": 7,
  "params": { "perception": 0.22, "separation": 0.08, "alignment": 1.6, "cohesion": 0.9 } }
```

```sh
node bin/kr8.js validate examples/flock.json
node bin/kr8.js run examples/flock.json --format json --out result.json
node bin/kr8.js run examples/cloth.json --format svg --out cloth.svg
node bin/kr8.js simulate --kind bounce --format csv --out final-frame.csv
```

Output formats: `summary` (Markdown), `json` (full result including sampled
frames), `csv` (final particle frame), `svg` (final particle frame as an
image). CSV/SVG need a particle kind, not `wave`/`heat`.

## Web studio

```sh
node bin/kr8.js serve --port 4173
```

Pick a kind, set element count, steps and seed, and watch the sampled frames
play on a canvas with a scrub bar. The studio caps a single request at
20,000 elements and 2,000 steps so it stays responsive; the CLI has the
full range.

## MCP server

For AI agents, KR-8 speaks MCP over stdio:

```sh
node bin/kr8.js mcp
```

Tools: `kr8_kinds`, `kr8_simulate`, `kr8_validate`, `kr8_benchmark`.

## Library use

```js
const { simulate, launch, validateSpec } = require('./src/sim');

const result = simulate({ kind: 'nbody', count: 500, steps: 300, seed: 42 });
console.log(result.final.kineticEnergy, result.elementStepsPerSecond);

// The kernel model itself:
const squares = new Float64Array(1000);
launch(1000, (tid) => { squares[tid] = tid * tid; });
```

## Parameters

All kinds accept `count`, `steps`, `dt`, `seed`, plus kind-specific
`params`:

- `gravity-well` / `nbody`: `strength`, `softening`
- `bounce`: `gravity`, `restitution` (0–1), `drag` ([0, 1))
- `flock`: `perception`, `separation`, `alignment`, `cohesion`
- `cloth`: `gravity`, `stiffness`
- `wave`: `damping`; `heat`: `diffusion`

For `cloth`, `count` is rounded to the nearest square grid. For `wave` and
`heat`, `count` is the grid side (max 256).

## Honest limits

- This is CPU JavaScript, not a GPU. It is fast for what it is (tens of
  millions of element-steps per second for simple kernels), but it will not
  touch CUDA throughput, and kernels run sequentially in one thread.
- `nbody` is direct O(n²) summation and is capped at 2,000 bodies. There is
  no Barnes–Hut tree or fast multipole method.
- Everything is 2D. There is no rigid-body engine, no collision between
  particles (except flocking avoidance), and no differentiability.
- Integration is semi-implicit Euler (Verlet for cloth), so energy drifts
  over long runs — the diagnostics show you exactly how much.
- Frames are sampled (about 40 per run, up to ~2,000 points each), so JSON
  output stays small; it is not a full trajectory dump.

## Tests

```sh
npm test   # 16 tests, node:test, no dependencies
```

Tests cover determinism, energy loss under restitution, box containment,
flock speed clamping, pinned cloth rows, wave/heat field behaviour,
exports, the MCP tools, and the HTTP studio API.

## License

MIT. See [LICENSE](LICENSE).
