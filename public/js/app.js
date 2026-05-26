import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ============================================================
//  Obsidian 3D Graph — main entry
// ============================================================

const state = {
  graphData: { nodes: [], links: [] },
  config: null,
  toggles: { orbit: true, pulse: true, particles: true },
  pulses: [], // active brain-wave pulses
  selected: null,
  lastUserInteract: 0,
};

const $ = sel => document.querySelector(sel);

// ============================================================
//  GRAPH SETUP
// ============================================================

const Graph = ForceGraph3D({
  controlType: 'orbit',
  rendererConfig: { antialias: true, alpha: true },
})(document.body)
  .backgroundColor('rgba(0,0,0,0)')
  .showNavInfo(false)
  .nodeRelSize(4)
  .nodeOpacity(0.95)
  .linkOpacity(0.35)
  .linkWidth(0.6)
  .linkDirectionalParticles(0)
  .cooldownTicks(140)
  .warmupTicks(40);

// Replace the canvas with our styled one
const gfxCanvas = Graph.renderer().domElement;
gfxCanvas.id = 'graph';
document.querySelector('canvas#graph')?.remove();
document.body.prepend(gfxCanvas);

// Mark user interaction to pause auto-orbit briefly
['mousedown', 'touchstart', 'wheel'].forEach(ev =>
  gfxCanvas.addEventListener(ev, () => { state.lastUserInteract = performance.now(); }, { passive: true })
);

// ============================================================
//  POST-PROCESSING — bloom for the brain-glow
// ============================================================

const renderer = Graph.renderer();
const scene = Graph.scene();
const camera = Graph.camera();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  1.1,   // strength
  0.85,  // radius
  0.15   // threshold
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

window.addEventListener('resize', () => {
  composer.setSize(window.innerWidth, window.innerHeight);
});

// ============================================================
//  NODE APPEARANCE — glowing spheres with halos
// ============================================================

function colorForNode(node) {
  if (node.type === 'tag') return new THREE.Color('#ff6b8a');
  // hubs lean gold, leaves lean cool
  const heat = Math.min(1, (node.degree || 0) / 12);
  const cold = new THREE.Color('#7a9fb8');
  const hot  = new THREE.Color('#d4a44a');
  return cold.lerp(hot, heat);
}

const haloMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uColor: { value: new THREE.Color('#d4a44a') },
    uTime:  { value: 0 },
    uIntensity: { value: 1.0 },
  },
  vertexShader: /* glsl */`
    varying vec3 vNormal;
    varying vec3 vView;
    void main() {
      vNormal = normalize(normalMatrix * normal);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */`
    uniform vec3 uColor;
    uniform float uTime;
    uniform float uIntensity;
    varying vec3 vNormal;
    varying vec3 vView;
    void main() {
      float rim = 1.0 - max(dot(vNormal, vView), 0.0);
      rim = pow(rim, 2.2);
      float breathe = 0.85 + 0.15 * sin(uTime * 1.6);
      gl_FragColor = vec4(uColor * rim * uIntensity * breathe, rim);
    }
  `,
});

Graph
  .nodeThreeObject(node => {
    const group = new THREE.Group();
    const color = colorForNode(node);
    const radius = 2.5 + Math.sqrt(node.degree || 0) * 0.9;

    // core
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
    );
    group.add(core);

    // halo
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 2.1, 20, 20),
      haloMat.clone()
    );
    halo.material.uniforms.uColor.value = color.clone();
    halo.material.uniforms.uIntensity.value = node.type === 'tag' ? 0.7 : 1.0;
    halo.userData.isHalo = true;
    halo.userData.phase = Math.random() * Math.PI * 2;
    group.add(halo);

    // gentle outer ring for tag nodes
    if (node.type === 'tag') {
      const ringGeo = new THREE.RingGeometry(radius * 1.4, radius * 1.5, 32);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color, side: THREE.DoubleSide, transparent: true, opacity: 0.4,
      }));
      ring.userData.isRing = true;
      group.add(ring);
    }

    group.userData.nodeRef = node;
    return group;
  })
  .nodeLabel(node => `
    <div style="
      font-family: 'Cormorant Garamond', serif;
      font-size: 16px;
      color: #e8e4d8;
      background: rgba(7,9,15,0.85);
      padding: 6px 12px;
      border: 1px solid rgba(232,228,216,0.15);
      backdrop-filter: blur(8px);
    ">${escapeHtml(node.name)}<span style="color:rgba(232,228,216,0.4);font-family:'JetBrains Mono',monospace;font-size:10px;margin-left:8px;">⌁ ${node.degree || 0}</span></div>
  `)
  .onNodeClick(node => {
    showInspector(node);
    focusNode(node);
    spawnPulseFromNode(node);
  });

// ============================================================
//  LINKS — colored by kind, with curvature
// ============================================================

Graph
  .linkColor(link => link.kind === 'tag' ? 'rgba(255,107,138,0.25)' : 'rgba(79,217,255,0.4)')
  .linkWidth(link => link.kind === 'tag' ? 0.3 : 0.7)
  .linkDirectionalParticles(link => state.toggles.particles ? (link.kind === 'tag' ? 0 : 2) : 0)
  .linkDirectionalParticleSpeed(0.008)
  .linkDirectionalParticleWidth(1.2)
  .linkDirectionalParticleColor(() => '#4fd9ff');

// ============================================================
//  BRAIN-WAVE PULSES
//  Spawned periodically from random hubs; travel along links.
// ============================================================

class Pulse {
  constructor(sourceId, scene) {
    this.id = Math.random();
    this.scene = scene;
    this.currentNodeId = sourceId;
    this.hops = 0;
    this.maxHops = 4 + Math.floor(Math.random() * 4);
    this.progress = 0;
    this.speed = 0.6 + Math.random() * 0.5; // units per second along edge

    const geo = new THREE.SphereGeometry(1.6, 12, 12);
    const mat = new THREE.MeshBasicMaterial({
      color: '#4fd9ff',
      transparent: true,
      opacity: 0.95,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    scene.add(this.mesh);

    // trail
    this.trailPoints = [];
    this.trailMax = 14;
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(this.trailMax * 3), 3));
    this.trailLine = new THREE.Line(tg, new THREE.LineBasicMaterial({
      color: '#4fd9ff', transparent: true, opacity: 0.55,
    }));
    scene.add(this.trailLine);

    this._pickNext();
  }

  _pickNext() {
    const candidates = state.graphData.links.filter(l => {
      const sid = typeof l.source === 'object' ? l.source.id : l.source;
      return sid === this.currentNodeId && l.kind !== 'tag';
    });
    if (candidates.length === 0) { this.dead = true; return; }
    this.currentLink = candidates[Math.floor(Math.random() * candidates.length)];
    this.fromNode = nodeObj(this.currentLink.source);
    this.toNode = nodeObj(this.currentLink.target);
    this.progress = 0;
  }

  update(dt) {
    if (this.dead) return;
    if (!this.fromNode || !this.toNode) { this.dead = true; return; }

    const dx = this.toNode.x - this.fromNode.x;
    const dy = this.toNode.y - this.fromNode.y;
    const dz = this.toNode.z - this.fromNode.z;
    const len = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1;

    this.progress += (this.speed * 40 * dt) / len;

    if (this.progress >= 1) {
      this.hops++;
      if (this.hops >= this.maxHops) { this.dead = true; return; }
      this.currentNodeId = typeof this.currentLink.target === 'object'
        ? this.currentLink.target.id
        : this.currentLink.target;
      // flash the destination node
      flashNode(this.currentNodeId);
      this._pickNext();
      if (this.dead) return;
    }

    const t = this.progress;
    this.mesh.position.set(
      this.fromNode.x + (this.toNode.x - this.fromNode.x) * t,
      this.fromNode.y + (this.toNode.y - this.fromNode.y) * t,
      this.fromNode.z + (this.toNode.z - this.fromNode.z) * t
    );

    // trail
    this.trailPoints.unshift(this.mesh.position.clone());
    if (this.trailPoints.length > this.trailMax) this.trailPoints.pop();
    const arr = this.trailLine.geometry.attributes.position.array;
    for (let i = 0; i < this.trailMax; i++) {
      const p = this.trailPoints[i] || this.mesh.position;
      arr[i*3] = p.x; arr[i*3+1] = p.y; arr[i*3+2] = p.z;
    }
    this.trailLine.geometry.attributes.position.needsUpdate = true;
  }

  destroy() {
    this.scene.remove(this.mesh);
    this.scene.remove(this.trailLine);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.trailLine.geometry.dispose();
    this.trailLine.material.dispose();
  }
}

function nodeObj(ref) {
  if (typeof ref === 'object') return ref;
  return state.graphData.nodes.find(n => n.id === ref);
}

function spawnPulseFromNode(node) {
  if (!state.toggles.pulse) return;
  state.pulses.push(new Pulse(node.id, scene));
}

function spawnRandomPulse() {
  if (!state.toggles.pulse) return;
  // bias toward high-degree nodes
  const noteNodes = state.graphData.nodes.filter(n => n.type === 'note' && (n.degree || 0) > 0);
  if (noteNodes.length === 0) return;
  const weighted = [];
  for (const n of noteNodes) {
    const w = 1 + (n.degree || 0);
    for (let i = 0; i < Math.min(w, 8); i++) weighted.push(n);
  }
  const source = weighted[Math.floor(Math.random() * weighted.length)];
  state.pulses.push(new Pulse(source.id, scene));
}

// flash a node briefly when a pulse arrives
const flashing = new Map(); // nodeId -> { until, originalScale }
function flashNode(nodeId) {
  const obj = Graph.graphData().nodes.find(n => n.id === nodeId)?.__threeObj;
  if (!obj) return;
  if (!flashing.has(nodeId)) {
    flashing.set(nodeId, { until: performance.now() + 600, base: obj.scale.x });
  } else {
    flashing.get(nodeId).until = performance.now() + 600;
  }
}

// ============================================================
//  ANIMATION LOOP
// ============================================================

const clock = new THREE.Clock();
let pulseTimer = 0;

function tick() {
  const dt = clock.getDelta();
  const t = clock.elapsedTime;

  // update halo shaders
  scene.traverse(obj => {
    if (obj.userData?.isHalo && obj.material.uniforms) {
      obj.material.uniforms.uTime.value = t + (obj.userData.phase || 0);
    }
    if (obj.userData?.isRing) {
      obj.rotation.z += dt * 0.3;
    }
  });

  // periodic random pulses (frequency scales with graph size)
  pulseTimer += dt;
  const targetInterval = Math.max(0.4, 3.0 - state.graphData.nodes.length * 0.005);
  if (pulseTimer > targetInterval && state.toggles.pulse) {
    pulseTimer = 0;
    spawnRandomPulse();
  }

  // update pulses
  for (const p of state.pulses) p.update(dt);
  // garbage-collect dead ones
  state.pulses = state.pulses.filter(p => {
    if (p.dead) { p.destroy(); return false; }
    return true;
  });

  // node flashes
  const now = performance.now();
  for (const [id, info] of flashing) {
    const obj = Graph.graphData().nodes.find(n => n.id === id)?.__threeObj;
    if (!obj) { flashing.delete(id); continue; }
    const remaining = info.until - now;
    if (remaining <= 0) {
      obj.scale.setScalar(info.base);
      flashing.delete(id);
    } else {
      const k = remaining / 600;
      obj.scale.setScalar(info.base * (1 + k * 0.8));
    }
  }

  // auto-orbit (if no recent user interaction)
  if (state.toggles.orbit && (now - state.lastUserInteract > 4000)) {
    const cam = Graph.camera();
    const dist = Math.sqrt(cam.position.x ** 2 + cam.position.z ** 2);
    const angle = Math.atan2(cam.position.z, cam.position.x) + dt * 0.05;
    cam.position.x = Math.cos(angle) * dist;
    cam.position.z = Math.sin(angle) * dist;
    cam.lookAt(0, 0, 0);
  }

  // No manual composer.render() here — 3d-force-graph drives rendering
  // and routes through our composer via the postProcessingComposer hook.
  requestAnimationFrame(tick);
}

// 3d-force-graph drives its own animation loop and calls renderer.render every frame.
// We hook into postProcessingComposer so it routes through our bloom composer instead.
// Our tick() runs in parallel for pulses, halos, flashes, auto-orbit — no extra rendering.
Graph.postProcessingComposer = () => composer;

requestAnimationFrame(tick);

// ============================================================
//  INSPECTOR
// ============================================================

const inspector = $('#inspector');
$('#ins-close').addEventListener('click', () => inspector.hidden = true);

function showInspector(node) {
  state.selected = node;
  $('#ins-kind').textContent = node.type;
  $('#ins-name').textContent = node.name;
  $('#ins-degree').textContent = `⌁ ${node.degree || 0} connections`;

  const tagsEl = $('#ins-tags');
  tagsEl.textContent = node.size ? `${formatBytes(node.size)}` : '';

  const linksEl = $('#ins-links');
  linksEl.innerHTML = '';
  const neighbors = new Set();
  for (const l of state.graphData.links) {
    const sid = typeof l.source === 'object' ? l.source.id : l.source;
    const tid = typeof l.target === 'object' ? l.target.id : l.target;
    if (sid === node.id) neighbors.add(tid);
    if (tid === node.id) neighbors.add(sid);
  }
  for (const nid of neighbors) {
    const n = state.graphData.nodes.find(x => x.id === nid);
    if (!n) continue;
    const li = document.createElement('li');
    li.textContent = n.name;
    li.addEventListener('click', () => {
      showInspector(n);
      focusNode(n);
    });
    linksEl.appendChild(li);
  }
  if (neighbors.size === 0) {
    linksEl.innerHTML = '<li style="cursor:default;color:var(--ink-faint)">no connections yet</li>';
  }
  inspector.hidden = false;
}

function focusNode(node) {
  const dist = 80;
  const ratio = 1 + dist / Math.hypot(node.x || 1, node.y || 1, node.z || 1);
  Graph.cameraPosition(
    { x: (node.x || 0) * ratio, y: (node.y || 0) * ratio, z: (node.z || 0) * ratio },
    node, 1200
  );
}

// ============================================================
//  CONTROLS
// ============================================================

document.querySelectorAll('[data-toggle]').forEach(btn => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.toggle;
    state.toggles[key] = !state.toggles[key];
    btn.classList.toggle('on', state.toggles[key]);
    if (key === 'particles') {
      Graph.linkDirectionalParticles(link =>
        state.toggles.particles ? (link.kind === 'tag' ? 0 : 2) : 0
      );
    }
  });
});
document.querySelector('[data-action="reset"]').addEventListener('click', () => {
  Graph.zoomToFit(800, 60);
  inspector.hidden = true;
});

document.addEventListener('keydown', e => {
  if (e.target.matches('input, textarea')) return;
  const map = { o: 'orbit', p: 'particles', b: 'pulse' };
  if (map[e.key.toLowerCase()]) {
    document.querySelector(`[data-toggle="${map[e.key.toLowerCase()]}"]`)?.click();
  }
  if (e.key.toLowerCase() === 'r') {
    document.querySelector('[data-action="reset"]')?.click();
  }
  if (e.key === 'Escape') inspector.hidden = true;
});

// ============================================================
//  DATA LOAD + LIVE UPDATES
// ============================================================

async function loadGraph() {
  try {
    const r = await fetch('/api/graph');
    const { graph, config } = await r.json();
    applyGraph(graph);
    state.config = config;
    hideBoot();
  } catch (e) {
    $('#stat-status').textContent = 'error';
    $('.boot-text').textContent = 'could not reach the server';
    console.error(e);
  }
}

function applyGraph(graph) {
  state.graphData = graph;
  Graph.graphData(graph);
  $('#stat-nodes').textContent = graph.nodes.length;
  $('#stat-edges').textContent = graph.links.length;
  $('#stat-status').textContent = 'live';
  // initial fit
  setTimeout(() => Graph.zoomToFit(800, 80), 800);
}

function hideBoot() {
  setTimeout(() => $('#boot').classList.add('gone'), 600);
}

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}`);
  ws.onmessage = ev => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'graph') {
        applyGraph(msg.graph);
        // celebrate the new growth: a few pulses from random nodes
        for (let i = 0; i < 3; i++) setTimeout(spawnRandomPulse, i * 200);
      }
    } catch {}
  };
  ws.onclose = () => {
    $('#stat-status').textContent = 'offline';
    setTimeout(connectWS, 2000);
  };
}

// ============================================================
//  UTIL
// ============================================================

function formatBytes(b) {
  if (!b) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

// ============================================================
//  BOOT
// ============================================================

loadGraph();
connectWS();
