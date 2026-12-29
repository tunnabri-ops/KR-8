'use strict';
const els = Object.fromEntries(['kind', 'count', 'steps', 'seed', 'run', 'desc', 'stats', 'canvas', 'play', 'scrub', 'frameLabel']
  .map((id) => [id, document.getElementById(id)]));
const ctx = els.canvas.getContext('2d');
let kinds = {};
let frames = [];
let frameIndex = 0;
let playing = true;
let timer = null;
let gridMode = false;

function draw() {
  const { width, height } = els.canvas;
  ctx.fillStyle = '#070b16';
  ctx.fillRect(0, 0, width, height);
  const frame = frames[frameIndex];
  if (!frame) return;
  if (gridMode) {
    const rows = frame.length;
    const cell = width / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < frame[y].length; x++) {
        const v = Math.max(-1, Math.min(1, frame[y][x]));
        ctx.fillStyle = v >= 0
          ? `rgba(56,189,248,${v.toFixed(3)})`
          : `rgba(244,114,182,${(-v).toFixed(3)})`;
        ctx.fillRect(x * cell, y * cell, cell + 1, cell + 1);
      }
    }
  } else {
    ctx.fillStyle = 'rgba(125,211,252,0.85)';
    for (const [x, y] of frame) {
      const cx = width / 2 + x * width * 0.47;
      const cy = height / 2 - y * height * 0.47;
      ctx.beginPath();
      ctx.arc(cx, cy, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  els.scrub.value = String(frameIndex);
  els.frameLabel.textContent = `frame ${frameIndex + 1}/${frames.length}`;
}

function tick() {
  if (playing && frames.length) {
    frameIndex = (frameIndex + 1) % frames.length;
    draw();
  }
}

async function run() {
  els.run.disabled = true;
  els.stats.textContent = 'Running...';
  try {
    const spec = {
      kind: els.kind.value,
      count: Number(els.count.value),
      steps: Number(els.steps.value),
      seed: Number(els.seed.value),
    };
    if (spec.kind === 'wave' || spec.kind === 'heat') spec.count = Math.min(spec.count, 160);
    const res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(spec),
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.errors || ['request failed']).join('; '));
    frames = data.frames;
    gridMode = data.kind === 'wave' || data.kind === 'heat';
    frameIndex = 0;
    els.scrub.max = String(Math.max(0, frames.length - 1));
    const lines = [
      `${data.kind}: ${data.count} elements x ${data.steps} steps`,
      `${data.elementSteps.toLocaleString()} element-steps in ${data.elapsedMs} ms`,
      `${data.elementStepsPerSecond.toLocaleString()} element-steps/s`,
    ];
    if (data.final.kineticEnergy !== undefined) {
      lines.push(`kinetic energy ${data.initial.kineticEnergy} -> ${data.final.kineticEnergy}`);
      lines.push(`max speed ${data.final.maxSpeed}`);
    } else {
      lines.push(`field mean ${data.final.mean}, max ${data.final.max}, min ${data.final.min}`);
    }
    els.stats.textContent = lines.join('\n');
    playing = true;
    els.play.textContent = 'Pause';
    draw();
  } catch (err) {
    els.stats.textContent = `Error: ${err.message}`;
  } finally {
    els.run.disabled = false;
  }
}

async function init() {
  const res = await fetch('/api/kinds');
  kinds = (await res.json()).kinds;
  for (const name of Object.keys(kinds)) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    els.kind.appendChild(option);
  }
  const syncDesc = () => { els.desc.textContent = kinds[els.kind.value] || ''; };
  els.kind.addEventListener('change', syncDesc);
  syncDesc();
  els.run.addEventListener('click', run);
  els.play.addEventListener('click', () => {
    playing = !playing;
    els.play.textContent = playing ? 'Pause' : 'Play';
  });
  els.scrub.addEventListener('input', () => {
    frameIndex = Number(els.scrub.value);
    draw();
  });
  timer = setInterval(tick, 90);
  await run();
}

init();
