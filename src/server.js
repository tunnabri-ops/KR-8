'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { KINDS, validateSpec, simulate } = require('./sim');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, name: 'KR-8' });
    if (url.pathname === '/api/kinds') return sendJson(res, 200, { kinds: KINDS });
    if (url.pathname === '/api/simulate' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > 65536) req.destroy(); });
      req.on('end', () => {
        let spec;
        try { spec = JSON.parse(body || '{}'); } catch { return sendJson(res, 400, { errors: ['body must be JSON'] }); }
        // Studio caps keep a single request snappy; the CLI has the full range.
        spec.count = Math.min(spec.count ?? 800, 20000);
        spec.steps = Math.min(spec.steps ?? 240, 2000);
        const errors = validateSpec(spec);
        if (errors.length) return sendJson(res, 400, { errors });
        try { return sendJson(res, 200, simulate(spec)); }
        catch (err) { return sendJson(res, 400, { errors: [err.message] }); }
      });
      return undefined;
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^[a-z0-9._-]+$/i.test(name)) { res.writeHead(404); return res.end('not found'); }
    const file = path.join(PUBLIC, name);
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain' });
      return res.end(data);
    });
    return undefined;
  });
}

module.exports = { createServer };
