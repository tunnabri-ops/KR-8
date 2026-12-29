#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { KINDS, validateSpec, simulate, benchmark, frameToCSV, frameToSVG, summaryMarkdown } = require('../src/sim');

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[key] = argv[++i];
      else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

function specFromArgs(args) {
  const spec = { kind: args.kind || 'gravity-well' };
  if (args.count) spec.count = Number(args.count);
  if (args.steps) spec.steps = Number(args.steps);
  if (args.dt) spec.dt = Number(args.dt);
  if (args.seed) spec.seed = Number(args.seed);
  return spec;
}

const HELP = `KR-8 — kernel-style simulations in plain JavaScript

Usage:
  kr8 kinds
  kr8 simulate [--kind gravity-well] [--count 2000] [--steps 300] [--seed 42]
               [--format summary|json|csv|svg] [--out file]
  kr8 validate <spec.json>
  kr8 run <spec.json> [--format summary|json|csv|svg] [--out file]
  kr8 bench [--kind gravity-well]
  kr8 serve [--port 4173]
  kr8 mcp
`;

function emit(result, args) {
  const format = args.format || 'summary';
  let text;
  if (format === 'json') text = JSON.stringify(result, null, 2) + '\n';
  else if (format === 'csv') {
    if (!Array.isArray(result.frames[0][0]) || typeof result.frames[0][0][0] !== 'number') {
      throw new Error('csv export needs a particle kind');
    }
    text = frameToCSV(result.frames[result.frames.length - 1]);
  } else if (format === 'svg') {
    if (typeof result.frames[0][0][0] !== 'number') throw new Error('svg export needs a particle kind');
    text = frameToSVG(result.frames[result.frames.length - 1], { title: `KR-8 ${result.kind}` });
  } else text = summaryMarkdown(result);
  if (args.out) { fs.writeFileSync(args.out, text); console.log(`wrote ${args.out}`); }
  else process.stdout.write(text);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || 'help';
  try {
    if (cmd === 'kinds') {
      for (const [name, desc] of Object.entries(KINDS)) console.log(`${name.padEnd(14)} ${desc}`);
    } else if (cmd === 'simulate') {
      emit(simulate(specFromArgs(args)), args);
    } else if (cmd === 'validate' || cmd === 'run') {
      if (!args._[1]) throw new Error(`${cmd} needs a spec file`);
      const spec = JSON.parse(fs.readFileSync(args._[1], 'utf8'));
      const errors = validateSpec(spec);
      if (errors.length) { console.error(errors.map((e) => `- ${e}`).join('\n')); process.exitCode = 1; return; }
      if (cmd === 'validate') console.log('spec is valid');
      else emit(simulate(spec), args);
    } else if (cmd === 'bench') {
      for (const row of benchmark(args.kind || 'gravity-well')) {
        console.log(`${row.kind} count=${row.count} steps=${row.steps} ${row.elapsedMs}ms ${row.elementStepsPerSecond.toLocaleString('en-US')} element-steps/s`);
      }
    } else if (cmd === 'serve') {
      const { createServer } = require('../src/server');
      const port = Number(args.port || 4173);
      createServer().listen(port, '127.0.0.1', () => console.log(`KR-8 studio at http://127.0.0.1:${port}`));
    } else if (cmd === 'mcp') {
      require('../src/mcp').run();
    } else {
      process.stdout.write(HELP);
    }
  } catch (err) {
    console.error(`error: ${err.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();
