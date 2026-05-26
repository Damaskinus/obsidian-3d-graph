# Obsidian 3D Graph

Visualize your Obsidian vault as a living 3D neural network. Links pulse like brain waves, nodes light up like synapses, and the graph grows in real-time as your vault evolves.

Point it at any Obsidian vault and watch your knowledge come alive.

![Obsidian 3D Graph Banner](docs/banner.png)

## ✨ Features

- **3D force-directed graph** built from your vault's `[[wikilinks]]`, tags, and frontmatter
- **Brain wave animations** — pulses travel along connections like action potentials
- **Synaptic nodes** — nodes glow and pulse based on connection density
- **Particle streams** flowing through every link
- **Auto-orbital camera** with intelligent focus on hubs
- **Live filesystem watcher** — graph mutates as you write notes
- **Zero config** — point it at any Obsidian vault and go

## 🚀 Quick start

```bash
git clone https://github.com/YOUR_USERNAME/obsidian-3d-graph
cd obsidian-3d-graph
npm install
npm start -- --vault "/path/to/your/obsidian/vault"
```

Then open `http://localhost:3737` in your browser.

## 🎮 Controls

| Action | Control |
|---|---|
| Rotate | Left click + drag |
| Pan | Right click + drag |
| Zoom | Scroll wheel |
| Focus node | Click node |
| Toggle auto-orbit | `O` |
| Toggle particles | `P` |
| Toggle pulses | `B` |
| Reset camera | `R` |

## ⚙️ Configuration

Create `obsidian3d.config.json` in the project root:

```json
{
  "vault": "/Users/you/Documents/MyVault",
  "port": 3737,
  "ignore": [".obsidian", ".trash", "templates"],
  "graph": {
    "linkColor": "#00d4ff",
    "nodeColor": "#ffd700",
    "background": "#0a0e1a",
    "pulseSpeed": 1.2,
    "particleCount": 3
  }
}
```

## 🧠 How it works

1. **Server** (Node.js) scans your vault, parses markdown for `[[links]]`, tags, frontmatter
2. **Watcher** (chokidar) monitors filesystem changes
3. **WebSocket** streams graph deltas to the client
4. **Frontend** renders with Three.js + 3d-force-graph, custom shaders for pulses

## 🤝 Contributing

PRs welcome! See `CONTRIBUTING.md`.

## 📜 License

MIT
