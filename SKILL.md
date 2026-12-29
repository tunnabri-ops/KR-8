---
name: kr8-simulations
description: Run deterministic kernel-style physics simulations (gravity, flocking, n-body, cloth, waves, heat) with KR-8 when a user wants a quick particle or grid simulation, a benchmark of element-steps per second, or an SVG/CSV frame export, without installing anything.
---

# KR-8 simulations

KR-8 is a zero-dependency Node.js tool. Simulations are described by a small
JSON spec and are deterministic for a given seed.

## Run a simulation

```sh
node bin/kr8.js simulate --kind gravity-well --count 3000 --steps 400 --seed 42
node bin/kr8.js run examples/flock.json
node bin/kr8.js kinds        # list all seven kinds
node bin/kr8.js bench        # element-steps per second at several sizes
```

Kinds: `gravity-well`, `bounce`, `flock`, `nbody`, `cloth`, `wave`, `heat`.
For `cloth`, `count` rounds to a square grid; for `wave`/`heat`, `count` is
the grid side (max 256). `nbody` is capped at 2,000 bodies.

## Output formats

- `--format summary` (default): Markdown with energy, bounds and throughput.
- `--format json`: full result including sampled frames.
- `--format csv` / `--format svg`: final particle frame (particle kinds only).
- `--out file`: write to a file instead of stdout.

## Validate before running

```sh
node bin/kr8.js validate spec.json
```

## MCP

`node bin/kr8.js mcp` starts an MCP stdio server with `kr8_kinds`,
`kr8_simulate`, `kr8_validate` and `kr8_benchmark`.

## Limits to state honestly

CPU JavaScript in one thread — not GPU throughput. 2D only, semi-implicit
Euler integration, no particle-particle collision outside flocking, and
frames are sampled rather than full trajectories.
