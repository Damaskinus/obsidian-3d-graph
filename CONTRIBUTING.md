# Contributing to Obsidian 3D Graph

Thanks for wanting to help. A few notes to make collaboration smooth.

## Dev setup

```bash
git clone <your-fork>
cd obsidian-3d-graph
npm install
npm run dev -- --vault "/path/to/test-vault"
```

The `dev` script uses Node's `--watch` flag and restarts the server on file changes.

## Project layout

```
obsidian-3d-graph/
├── server/
│   ├── index.js          # Express + WS + chokidar watcher
│   └── parser.js         # markdown → graph (wikilinks, tags, frontmatter)
├── public/
│   ├── index.html
│   ├── css/app.css
│   └── js/app.js         # Three.js scene, shaders, pulses, inspector
├── package.json
└── obsidian3d.config.example.json
```

## Adding a feature

Common extension points:

- **New link types** — edit `parser.js`, then add styling in `app.js` (look for `linkColor` / `linkWidth`).
- **New node visuals** — `nodeThreeObject()` in `app.js`. Halos use a custom `ShaderMaterial`.
- **New animations** — drop a new class next to `Pulse` and update it in the main `tick()` loop.
- **New HUD elements** — `index.html` for markup, `app.css` for styles.

## Conventions

- Single quotes, no semicolons-at-EOL philosophy is not strict — keep it readable.
- ES modules everywhere (`"type": "module"`).
- No build step. Stay simple. If you need TS/bundling later, propose it in an issue first.

## Testing

There's no formal test suite yet. Manual checklist for PRs:

- [ ] Run against a small vault (5–10 notes) — graph renders correctly
- [ ] Create / edit / delete a note while server is running — graph updates live
- [ ] Click a node — inspector shows correct connections
- [ ] Keyboard shortcuts work (O, P, B, R, Esc)
- [ ] No console errors

## Bugs & ideas

Open an issue with:
- Vault size (number of notes / links if you can estimate)
- OS + Node version
- Screenshot or console error if visual
