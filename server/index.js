import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import chokidar from 'chokidar';
import minimist from 'minimist';
import { parseNote, parseVault, buildGraph } from './parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

// ---------- Config ----------
const argv = minimist(process.argv.slice(2));
let config = {
  vault: argv.vault || process.env.OBSIDIAN3D_VAULT,
  port: argv.port || 3737,
  ignore: ['.obsidian', '.trash', '.git', 'node_modules'],
  graph: {
    linkColor: '#00d4ff',
    nodeColor: '#ffd700',
    tagColor: '#ff4d8d',
    background: '#0a0e1a',
    pulseSpeed: 1.2,
    particleCount: 3,
  },
};

try {
  const cfgFile = await fs.readFile(path.join(PROJECT_ROOT, 'obsidian3d.config.json'), 'utf8');
  const file = JSON.parse(cfgFile);
  config = { ...config, ...file, graph: { ...config.graph, ...(file.graph || {}) } };
} catch { /* no config file is fine */ }

if (!config.vault) {
  console.error('\n  ❌  No vault specified.\n');
  console.error('     Use:  npm start -- --vault "/path/to/your/vault"');
  console.error('     Or set OBSIDIAN3D_VAULT, or create obsidian3d.config.json\n');
  process.exit(1);
}

config.vault = path.resolve(config.vault);
try {
  const s = await fs.stat(config.vault);
  if (!s.isDirectory()) throw new Error('not a directory');
} catch (e) {
  console.error(`\n  ❌  Vault not found at: ${config.vault}\n`);
  process.exit(1);
}

console.log(`\n  ◉  Obsidian 3D Graph`);
console.log(`     vault: ${config.vault}`);

// ---------- Initial scan ----------
console.log(`     scanning vault…`);
const t0 = Date.now();
let notes = await parseVault(config.vault, config.ignore);
console.log(`     parsed ${notes.size} notes in ${Date.now() - t0}ms`);

// ---------- HTTP server ----------
const app = express();
app.use(express.static(path.join(PROJECT_ROOT, 'public')));

app.get('/api/graph', (req, res) => {
  res.json({ graph: buildGraph(notes), config: config.graph });
});

app.get('/api/note/:id(*)', (req, res) => {
  const note = notes.get(req.params.id);
  if (!note) return res.status(404).json({ error: 'not found' });
  res.json(note);
});

const server = http.createServer(app);

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server });
const clients = new Set();
wss.on('connection', ws => {
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
});
function broadcast(msg) {
  const str = JSON.stringify(msg);
  for (const ws of clients) {
    if (ws.readyState === 1) ws.send(str);
  }
}

// ---------- Watcher ----------
const watcher = chokidar.watch(config.vault, {
  ignored: p => config.ignore.some(part => p.includes(`${path.sep}${part}`)),
  ignoreInitial: true,
  awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
});

let pending = null;
function scheduleRebroadcast() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    broadcast({ type: 'graph', graph: buildGraph(notes) });
  }, 150);
}

async function onChange(absPath) {
  if (!absPath.toLowerCase().endsWith('.md')) return;
  try {
    const note = await parseNote(absPath, config.vault);
    notes.set(note.id, note);
    scheduleRebroadcast();
  } catch (e) {
    console.warn(`[watcher] parse failed: ${absPath} — ${e.message}`);
  }
}
function onUnlink(absPath) {
  if (!absPath.toLowerCase().endsWith('.md')) return;
  const rel = path.relative(config.vault, absPath).replace(/\.md$/i, '');
  if (notes.delete(rel)) scheduleRebroadcast();
}

watcher.on('add', onChange);
watcher.on('change', onChange);
watcher.on('unlink', onUnlink);

// ---------- Start ----------
server.listen(config.port, () => {
  console.log(`     ready → http://localhost:${config.port}\n`);
});
