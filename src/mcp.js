'use strict';
/** Minimal MCP stdio server (JSON-RPC 2.0, newline-delimited). */
const readline = require('node:readline');
const { KINDS, validateSpec, simulate, benchmark, summaryMarkdown } = require('./sim');

const TOOLS = [
  {
    name: 'kr8_kinds',
    description: 'List the simulation kinds KR-8 can run.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'kr8_simulate',
    description: 'Run a deterministic kernel-style simulation and return a summary with diagnostics.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: Object.keys(KINDS) },
        count: { type: 'integer', minimum: 1, maximum: 200000 },
        steps: { type: 'integer', minimum: 1, maximum: 100000 },
        dt: { type: 'number' },
        seed: { type: 'integer' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'kr8_validate',
    description: 'Validate a simulation spec without running it.',
    inputSchema: { type: 'object', properties: { spec: { type: 'object' } }, required: ['spec'] },
  },
  {
    name: 'kr8_benchmark',
    description: 'Benchmark element-steps per second for a simulation kind.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: Object.keys(KINDS) } },
    },
  },
];

function callTool(name, args = {}) {
  if (name === 'kr8_kinds') return JSON.stringify(KINDS, null, 2);
  if (name === 'kr8_validate') {
    const errors = validateSpec(args.spec);
    return errors.length ? `invalid:\n- ${errors.join('\n- ')}` : 'spec is valid';
  }
  if (name === 'kr8_benchmark') return JSON.stringify(benchmark(args.kind || 'gravity-well'), null, 2);
  if (name === 'kr8_simulate') {
    const spec = { ...args, count: Math.min(args.count ?? 800, 20000), steps: Math.min(args.steps ?? 240, 2000) };
    return summaryMarkdown(simulate(spec));
  }
  throw new Error(`unknown tool: ${name}`);
}

function run() {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
    const fail = (message) => process.stdout.write(JSON.stringify({
      jsonrpc: '2.0', id: msg.id, error: { code: -32000, message },
    }) + '\n');
    try {
      if (msg.method === 'initialize') {
        reply({
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'kr8', version: '1.0.0' },
        });
      } else if (msg.method === 'tools/list') {
        reply({ tools: TOOLS });
      } else if (msg.method === 'tools/call') {
        const text = callTool(msg.params.name, msg.params.arguments || {});
        reply({ content: [{ type: 'text', text }] });
      } else if (msg.id !== undefined) {
        fail(`unsupported method: ${msg.method}`);
      }
    } catch (err) {
      fail(err.message);
    }
  });
}

module.exports = { run, callTool, TOOLS };
