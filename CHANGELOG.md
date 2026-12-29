# Changelog

## 1.0.0

- Kernel launch model over flat typed arrays with seeded, deterministic runs.
- Seven simulation kinds: gravity-well, bounce, flock (spatial hash grid),
  nbody (direct summation), cloth (Verlet + distance constraints), wave and
  heat (grid stencils).
- Diagnostics per run: kinetic energy, momentum, max speed, bounds, and
  element-steps per second.
- CLI (`kinds`, `simulate`, `validate`, `run`, `bench`, `serve`, `mcp`) with
  summary, JSON, CSV and SVG output.
- Local web studio with canvas playback and frame scrubbing.
- MCP stdio server with four tools.
