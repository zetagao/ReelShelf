'use strict'
const path = require('node:path')
const lib = require('./library.cjs')
const fs = require('node:fs/promises')

// Scan only changed branches. Never expand an individually granted path
// or publish a branch as a new library root.
async function incremental(db, targets, progress, signal, unavailable, checkpoint, onDirectory) {
  const roots = db.roots
  const dirty = targets
    .filter((p) => roots.some((r) => lib.inside(p, r)) && !db.excluded.some((e) => lib.inside(p, e)))
    .reduce(lib.addRoot, [])
  const affected = (p) => dirty.some((r) => lib.inside(p, r))
  const old = db.items.filter((x) => affected(x.path))
  const blocked = new Set(dirty.filter((r) => [...unavailable].some((u) => lib.inside(r, u))))
  const next = await lib.scan(
    dirty,
    old,
    progress,
    signal,
    db.excluded,
    [],
    blocked,
    checkpoint,
    onDirectory
  )
  for (const x of next.items) x.root = roots.find((r) => lib.inside(x.path, r)) || x.root
  for (const key of ['errors', 'cloud', 'offline'])
    next[key] = [...new Set([...db[key].filter((p) => !affected(p)), ...next[key]])]
  next.items = [...db.items.filter((x) => !affected(x.path)), ...next.items]
  next.dirs = Math.max(db.dirs || 0, next.dirs)
  next.files = lib.individualFiles(db.files, roots, db.excluded)
  return next
}
function changedFolder(root, name, excluded) {
  if (!name) return root
  const full = path.resolve(root, name)
  if (!lib.inside(full, root) || excluded.some((p) => lib.inside(full, p))) return null
  if (
    name
      .split('/')
      .some(
        (p) =>
          p.startsWith('.') ||
          p === 'node_modules' ||
          /\.(app|bundle|photoslibrary|fcpbundle|imovielibrary)$/i.test(p)
      )
  )
    return null
  return full === root ? root : path.dirname(full)
}
const marker = (s) => [s.dev, s.ino, s.mtimeMs, s.ctimeMs].join(':')
async function changedSince(snapshot, roots, offline, errors) {
  const dirty = []
  for (const root of roots) if (!snapshot.has(root) || offline.includes(root)) dirty.push(root)
  for (const p of errors) {
    const r = roots.find((r) => lib.inside(p, r))
    if (r) dirty.push(p === r ? r : path.dirname(p))
  }
  const entries = [...snapshot]
  for (let i = 0; i < entries.length; i += 12) {
    await Promise.all(
      entries.slice(i, i + 12).map(async ([dir, before]) => {
        if (dirty.some((t) => lib.inside(dir, t))) return
        const stat = await fs.lstat(dir).catch(() => null)
        if (!stat || !stat.isDirectory()) dirty.push(roots.includes(dir) ? dir : path.dirname(dir))
        else if (before !== marker(stat)) dirty.push(dir)
      })
    )
  }
  return dirty.reduce(lib.addRoot, [])
}
module.exports = { incremental, changedFolder, marker, changedSince }
