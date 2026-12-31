'use strict'
const tr = require('./locale.js')
const path = require('node:path')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const lib = require('./library.cjs')
const kinds = new Set(['set', 'list', 'version'])
const unique = (a) => [...new Set(a)]
function change(db, { op, id, kind, name, ids = [], parent = '', before = '', cover }, index) {
  const members = unique(ids)
  if (members.some((k) => !index.has(k))) throw Error(tr('部分视频已不在资料库中，请刷新'))
  const records = db.shelves
  let record = records.find((x) => x.id === id)
  if (op !== 'new' && !record) throw Error(tr('此分组已移除'))
  if (op === 'new' || op === 'rename') {
    name = String(name || '')
      .trim()
      .slice(0, 64)
    kind = record?.kind || kind
    if (!name || !kinds.has(kind)) throw Error(tr('请填写名称'))
    if (
      parent &&
      (kind !== 'set' ||
        id === parent ||
        records.some((c) => id && c.parent === id) ||
        !records.some((x) => x.kind === 'set' && x.id === parent && !x.parent))
    )
      throw Error(tr('上级素材集无效'))
    if (records.some((x) => x.kind === kind && x.parent === parent && x.id !== id && x.name === name))
      throw Error(tr('同一位置已有这个名称'))
    if (op === 'new') {
      if (kind === 'version' && members.length < 2) throw Error(tr('请至少选择两个版本'))
      record = { kind, id: randomUUID(), ids: members, name, parent, cover: members[0] || '' }
      records.push(record)
    } else Object.assign(record, { name, parent })
  } else if (op === 'delete') {
    if (records.some((x) => x.parent === id)) throw Error(tr('请先移走下级素材集'))
    records.splice(records.indexOf(record), 1)
  } else if (op === 'cover') {
    if (!record.ids.includes(cover)) throw Error(tr('请选择组内视频'))
    record.cover = cover
    if (record.kind === 'version') record.ids = [cover, ...record.ids.filter((x) => x !== cover)]
  } else if (op === 'replace' && record.kind === 'list') {
    if (
      Array.isArray(before) &&
      (before.length !== record.ids.length || before.some((k, i) => record.ids[i] !== k))
    )
      throw Error(tr('保存的播放列表已变化，请重新核对'))
    record.ids = members
  } else if (op === 'add') record.ids = unique([...record.ids, ...members])
  else if (op === 'remove' || op === 'sort') {
    const take = new Set(members)
    if (op === 'sort' && take.has(before)) return id
    const next = record.ids.filter((x) => !take.has(x))
    if (op === 'sort') {
      const at = before ? next.indexOf(before) : next.length
      if (at < 0) throw Error(tr('排序位置已改变'))
      next.splice(at, 0, ...members)
    }
    record.ids = next
  } else throw Error(tr('不支持的分组操作'))
  if (!record.ids.includes(record.cover)) record.cover = record.ids[0] || ''
  return record.id
}
function remap(db, moved, removed = new Set()) {
  for (const group of db.shelves) {
    group.ids = unique(group.ids.filter((id) => !removed.has(id)).map((id) => moved[id] || id))
    group.cover = moved[group.cover] || group.cover
    if (!group.ids.includes(group.cover)) group.cover = group.ids[0] || ''
  }
}
function reconcile(db, old, items) {
  const moved = {},
    byStamp = new Map(items.map((x) => [x.stamp, x.id])),
    live = new Map(items.map((x) => [x.id, x]))
  const removed = new Set()
  for (const group of db.shelves)
    for (const id of group.ids) {
      const x = old.get(id)
      if (!x) continue
      const same = live.get(id)
      if (
        same &&
        (same.stamp === x.stamp ||
          same.stamp.slice(same.stamp.indexOf(':')) === x.stamp.slice(x.stamp.indexOf(':')))
      )
        continue
      const to = byStamp.get(x.stamp)
      if (to) moved[id] = to
      else removed.add(id)
    }
  remap(db, moved, removed)
}
function backupFile(dir, db, reason = 'manual') {
  fs.mkdirSync(dir, { recursive: true })
  const name = String(Date.now()) + '-' + reason + '.json'
  lib.save(path.join(dir, name), db)
  for (const p of list(dir)
    .filter((p) => p.endsWith('-' + reason + '.json'))
    .slice(reason === 'auto' ? 5 : 3))
    fs.unlinkSync(path.join(dir, p))
  return name
}
function list(dir) {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((x) => /^\d{13}-(auto|manual|restore)\.json$/.test(x))
    .sort()
    .reverse()
}
function parseBackup(text) {
  const data = JSON.parse(text)
  const absolute = (p) =>
    typeof p === 'string' && path.isAbsolute(p) && path.resolve(p) === p && !p.includes('\0')
  const id = (k) => typeof k === 'string' && /^[a-f0-9]{32}$/.test(k)
  const strings = (value) => Array.isArray(value) && value.every((t) => typeof t === 'string')
  const validScene = (v) =>
    !v ||
    (strings(v.tags) && strings(v.labels) && typeof v.text === 'string' && typeof v.search === 'string')
  const files = new Set(data?.files || [])
  const validGroup = (g) =>
    kinds.has(g.kind) &&
    typeof g.name === 'string' &&
    Array.isArray(g.ids) &&
    g.ids.every(id) &&
    typeof g.id === 'string'
  if (
    !Array.isArray(data?.items) ||
    new Set(data.items.map((x) => x.id)).size !== data.items.length ||
    (data.driveIds !== undefined &&
      (!data.driveIds ||
        typeof data.driveIds !== 'object' ||
        !Object.entries(data.driveIds).every(([p, id]) => absolute(p) && typeof id === 'string'))) ||
    (data.shelves !== undefined && !Array.isArray(data.shelves)) ||
    (data.smart !== undefined && !Array.isArray(data.smart)) ||
    !Array.isArray(data.roots) ||
    !Array.isArray(data.groups) ||
    !data.groups.every((g) => Array.isArray(g) && g.every(id)) ||
    !['roots', 'files', 'excluded', 'errors', 'offline', 'cloud'].every(
      (k) => data[k] === undefined || (Array.isArray(data[k]) && data[k].every(absolute))
    ) ||
    !(data.shelves || []).every(validGroup) ||
    !(data.smart || []).every(
      (s) => typeof s.name === 'string' && s.filter && typeof s.filter === 'object'
    ) ||
    !data.items.every(
      (x) =>
        validScene(x.vision) &&
        Number.isFinite(x.size) &&
        Number.isFinite(x.rating) &&
        absolute(x.path) &&
        x.folder === path.dirname(x.path) &&
        x.id === lib.keyOf(x.path) &&
        x.name === path.basename(x.path) &&
        lib.formats.has(path.extname(x.path).slice(1).toLowerCase()) &&
        x.ext === path.extname(x.path).slice(1).toUpperCase() &&
        typeof x.stamp === 'string' &&
        Array.isArray(x.tags) &&
        x.tags.every((t) => typeof t === 'string') &&
        (files.has(x.path) || (data.roots.includes(x.root) && lib.inside(x.path, x.root)))
    )
  )
    throw Error(tr('无法读取此 ReelShelf 备份，保留现有资料库'))
  // Do not restore executable undo plans from a portable JSON file.
  return Object.fromEntries(
    Object.entries(data).filter(([k]) =>
      [
        'items',
        'roots',
        'groups',
        'smart',
        'shelves',
        'excluded',
        'files',
        'errors',
        'offline',
        'cloud',
        'driveIds',
        'updated',
        'checked'
      ].includes(k)
    )
  )
}
function rebase(db, from, to) {
  if (!db.roots.includes(from) || !db.offline.includes(from)) throw Error(tr('只能重新关联离线位置'))
  if (
    db.roots.some((r) => r !== from && (lib.inside(to, r) || lib.inside(r, to))) ||
    db.excluded.some((p) => lib.inside(to, p))
  )
    throw Error(tr('所选位置与现有扫描范围重叠'))
  const fix = (p) => (p && lib.inside(p, from) ? path.join(to, path.relative(from, p)) : p)
  const moved = {}
  const previous = db.items.map((x) => {
    if (x.root !== from) return x
    const p = fix(x.path),
      id = lib.keyOf(p)
    moved[x.id] = id
    return { ...x, path: p, id, root: to, folder: path.dirname(p) }
  })
  return {
    previous,
    moved,
    roots: db.roots.map(fix),
    excluded: db.excluded.map(fix),
    smart: db.smart.map((s) => ({ ...s, filter: { ...s.filter, folder: fix(s.filter.folder) } }))
  }
}
async function cacheInfo(dirs, limit = Infinity, protect = '') {
  const rows = []
  for (const [kind, dir] of Object.entries(dirs)) {
    for (const d of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (!d.isFile() || !/^[a-f0-9]{32}\.(jpg|mp4|json)$/.test(d.name)) continue
      const file = path.join(dir, d.name)
      const s = await fs.promises.stat(file).catch(() => null)
      if (s) rows.push({ kind, file, bytes: s.size, time: s.mtimeMs })
    }
  }
  const result = { total: 0, thumbs: 0, proxies: 0, waves: 0 }
  for (const r of rows) {
    result.total += r.bytes
    result[r.kind] += r.bytes
  }
  for (const r of rows.sort((a, b) => a.time - b.time)) {
    if (result.total <= limit) break
    if (r.file === protect) continue
    if (
      await fs.promises.unlink(r.file).then(
        () => true,
        () => false
      )
    ) {
      result.total -= r.bytes
      result[r.kind] -= r.bytes
    }
  }
  return result
}
module.exports = { change, remap, reconcile, backupFile, list, parseBackup, rebase, cacheInfo }
