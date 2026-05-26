import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';

// Matches [[Link]], [[Link|alias]], [[Link#heading]], [[Link#heading|alias]]
const WIKILINK_RE = /\[\[([^\[\]|#]+?)(?:#[^\[\]|]+)?(?:\|[^\[\]]+)?\]\]/g;
// Matches #tag (but not #1, #, or inside code blocks — basic guard)
const TAG_RE = /(?:^|\s)#([a-zA-Z][a-zA-Z0-9_\-/]*)/g;
// Strip fenced code blocks before tag extraction (to avoid CSS/markdown noise)
const CODE_BLOCK_RE = /```[\s\S]*?```|`[^`\n]*`/g;

/**
 * Parse a single markdown file into a node descriptor.
 * @param {string} absPath - absolute path to the .md file
 * @param {string} vaultRoot - absolute path to vault root
 */
export async function parseNote(absPath, vaultRoot) {
  const raw = await fs.readFile(absPath, 'utf8');
  const rel = path.relative(vaultRoot, absPath);
  const id = rel.replace(/\.md$/i, '');
  const name = path.basename(id);

  let data = {};
  let content = raw;
  try {
    const fm = matter(raw);
    data = fm.data || {};
    content = fm.content;
  } catch {
    // malformed frontmatter — treat whole file as content
  }

  const stripped = content.replace(CODE_BLOCK_RE, '');

  const links = new Set();
  for (const m of stripped.matchAll(WIKILINK_RE)) {
    const target = m[1].trim();
    if (target) links.add(target);
  }

  const tags = new Set();
  // frontmatter tags
  const fmTags = data.tags || data.tag;
  if (Array.isArray(fmTags)) fmTags.forEach(t => tags.add(String(t)));
  else if (typeof fmTags === 'string') fmTags.split(/[,\s]+/).forEach(t => t && tags.add(t));
  // inline tags
  for (const m of stripped.matchAll(TAG_RE)) {
    tags.add(m[1]);
  }

  const stats = await fs.stat(absPath);

  return {
    id,
    name,
    path: rel,
    size: stats.size,
    mtime: stats.mtimeMs,
    links: [...links],
    tags: [...tags],
    frontmatter: data,
  };
}

/**
 * Walk vault and parse all .md files.
 */
export async function parseVault(vaultRoot, ignore = []) {
  const ignoreSet = new Set(ignore);
  const notes = new Map();

  async function walk(dir) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.') continue;
      if (ignoreSet.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        try {
          const note = await parseNote(full, vaultRoot);
          notes.set(note.id, note);
        } catch (err) {
          console.warn(`[parser] failed ${full}: ${err.message}`);
        }
      }
    }
  }

  await walk(vaultRoot);
  return notes;
}

/**
 * Resolve link targets — Obsidian matches by basename if no folder specified.
 * Returns a Map from raw link text -> resolved note id (or null).
 */
export function resolveLinks(notes) {
  const byBasename = new Map();
  const byId = new Map();
  for (const note of notes.values()) {
    byId.set(note.id.toLowerCase(), note.id);
    const base = note.name.toLowerCase();
    if (!byBasename.has(base)) byBasename.set(base, note.id);
  }

  const resolved = new Map();
  for (const note of notes.values()) {
    for (const link of note.links) {
      const key = link.toLowerCase();
      const id = byId.get(key) || byBasename.get(key) || null;
      resolved.set(`${note.id}::${link}`, id);
    }
  }
  return resolved;
}

/**
 * Build graph payload: nodes + links + tag-nodes for visualization.
 */
export function buildGraph(notes) {
  const resolved = resolveLinks(notes);
  const tagSet = new Set();
  for (const n of notes.values()) n.tags.forEach(t => tagSet.add(t));

  const nodes = [];
  const links = [];

  for (const note of notes.values()) {
    nodes.push({
      id: note.id,
      name: note.name,
      type: 'note',
      size: note.size,
      mtime: note.mtime,
      degree: 0, // filled below
    });
  }

  for (const tag of tagSet) {
    nodes.push({ id: `#${tag}`, name: `#${tag}`, type: 'tag', degree: 0 });
  }

  const degree = new Map();
  const bump = id => degree.set(id, (degree.get(id) || 0) + 1);

  for (const note of notes.values()) {
    for (const link of note.links) {
      const target = resolved.get(`${note.id}::${link}`);
      if (target) {
        links.push({ source: note.id, target, kind: 'wikilink' });
        bump(note.id);
        bump(target);
      }
    }
    for (const tag of note.tags) {
      links.push({ source: note.id, target: `#${tag}`, kind: 'tag' });
      bump(note.id);
      bump(`#${tag}`);
    }
  }

  for (const node of nodes) node.degree = degree.get(node.id) || 0;

  return { nodes, links };
}
