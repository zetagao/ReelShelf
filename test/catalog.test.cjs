'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const lib = require('../app/library.cjs')
const catalog = require('../app/catalog.cjs')
const { incremental, marker, changedSince, changedFolder } = require('../app/changes.cjs')
const { concepts } = require('../app/local-media.cjs')
async function setup(t) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'rs-changes-')))
  t.after(() => fs.rm(dir, { force: true, recursive: true }))
  const roots = ['A', 'B'].map((name) => path.join(dir, name))
  for (const root of roots) {
    await fs.mkdir(root)
    await fs.writeFile(path.join(root, 'test.mov'), 'data')
  }
  const stamps = new Map()
  const result = await lib.scan(
    roots,
    [],
    () => {},
    undefined,
    [],
    [],
    new Set(),
    null,
    (p, s) => stamps.set(p, marker(s))
  )
  const db = { ...result, roots, shelves: [], smart: [], excluded: [], groups: [] }
  return { dir, db, roots, stamps, index: new Map(db.items.map((x) => [x.id, x])) }
}
test('updating a playlist does not overwrite changes made after preview', async (t) => {
  const { db, index } = await setup(t)
  const ids = db.items.map((x) => x.id)
  const id = catalog.change(db, { op: 'new', kind: 'list', name: '预览', ids }, index)
  const payload = { op: 'replace', id, ids: ids.slice(1), before: ids.slice() }
  catalog.change(db, { op: 'sort', id, ids: [ids[1]], before: ids[0] }, index)
  assert.throws(() => catalog.change(db, payload, index), /已变化/)
  assert.deepEqual(db.shelves[0].ids, ids.slice().reverse())
  catalog.change(db, { ...payload, before: ids.slice().reverse() }, index)
  assert.deepEqual(db.shelves[0].ids, ids.slice(1))
})
test('incremental scan confines newly found files to changed branches and keeps source metadata', async (t) => {
  const { db, roots, stamps } = await setup(t)
  assert.deepEqual(await changedSince(stamps, roots, [], []), [])
  const [a, b] = db.items
  a.fav = true
  for (const root of roots) await fs.writeFile(path.join(root, 'extra.mov'), 'hello')
  assert.deepEqual((await changedSince(stamps, roots, [], [])).sort(), roots)
  const next = await incremental(db, [roots[0]], () => {}, undefined, new Set())
  assert.equal(next.items.length, 3)
  assert.equal(next.items.find((x) => x.id === a.id).fav, true)
  assert.equal(
    next.items.find((x) => x.id === b.id),
    b
  )
  assert.equal(next.items.find((x) => x.name === 'extra.mov').root, roots[0])
  assert.equal(changedFolder(roots[0], 'Shots/a.mov', []), roots[0] + '/Shots')
  for (const file of ['../a.mov', '.Trash/clip.mov', 'No.app/video.mov', 'Private/test.mov'])
    assert.equal(changedFolder(roots[0], file, [roots[0] + '/Private']), null)
  const report = await incremental(db, [roots[0]], () => {}, undefined, new Set([roots[0]]))
  assert.equal(report.items.length, 2)
  assert.equal(report.items.find((x) => x.id === a.id).offline, true)
})
test('a subdirectory refresh keeps the parent root, excludes siblings and respects cancel', async (t) => {
  const { db, roots } = await setup(t)
  const child = roots[0] + '/scenes'
  await fs.mkdir(child)
  await fs.writeFile(child + '/test.mov', 'b')
  const excluded = child + '/hidden.mov'
  await fs.writeFile(excluded, 'c')
  db.excluded = [excluded]
  const changed = await incremental(db, [child], () => {}, undefined, new Set())
  assert.equal(changed.items.length, 3)
  assert.equal(changed.items.find((x) => x.folder === child).root, roots[0])
  const ctrl = new AbortController()
  ctrl.abort()
  await assert.rejects(
    incremental(db, [child], () => {}, ctrl.signal, new Set()),
    /abort/i
  )
})
test('collections do not duplicate members and survive path changes, replacements do not inherit membership', async (t) => {
  const { db, index } = await setup(t)
  const [a, b] = [...index.keys()]
  const add = (p) => catalog.change(db, p, index)
  const id = add({ op: 'new', kind: 'set', name: 'A', ids: [a, b, a] })
  const sub = add({ op: 'new', kind: 'set', name: 'B', parent: id, ids: [b] })
  assert.throws(() => add({ op: 'delete', id }), /下级/)
  assert.throws(() => add({ op: 'rename', id: sub, name: 'bad', parent: sub }), /上级/)
  add({ op: 'sort', id, ids: [b], before: a })
  assert.deepEqual(db.shelves[0].ids, [b, a])
  add({ op: 'cover', id, cover: b })
  assert.throws(() => add({ op: 'new', name: 'A', kind: 'set' }), /名称/)
  const old = index.get(b),
    newPath = old.folder + '/renamed.mov'
  await fs.rename(old.path, newPath)
  const next = await lib.scan(db.roots, db.items)
  catalog.reconcile(db, index, next.items)
  assert.equal(db.shelves[0].cover, lib.keyOf(newPath))
  assert.equal(db.shelves[1].ids[0], lib.keyOf(newPath))
  await fs.writeFile(newPath, 'different footage')
  catalog.reconcile(db, new Map(next.items.map((x) => [x.id, x])), (await lib.scan(db.roots)).items)
  assert.deepEqual(db.shelves[0].ids, [a])
  assert.equal(db.shelves[1].ids.length, 0)
})
test('backups rotate, validate video paths and never restore an undo plan from an external file', async (t) => {
  const { dir, db } = await setup(t)
  const root = dir + '/backups'
  db.journal = [{ op: 'undo' }]
  for (let i = 0; i < 7; i++) {
    catalog.backupFile(root, db, 'auto')
    await new Promise((r) => setTimeout(r, 3))
  }
  assert.equal(catalog.list(root).length, 5)
  const file = path.join(root, catalog.list(root)[0])
  const ready = catalog.parseBackup(await fs.readFile(file, 'utf8'))
  assert.equal(ready.journal, undefined)
  assert.equal(ready.items.length, 2)
  assert.throws(() => catalog.parseBackup('{}'))
  db.items[0].path = '/Users/other/clip.mov'
  assert.throws(() => catalog.parseBackup(JSON.stringify(db)))
})
test('relinking refuses active and overlapping roots and preserves relative paths', async (t) => {
  const { dir, db, roots } = await setup(t)
  const moved = dir + '/new'
  assert.throws(() => catalog.rebase(db, roots[0], moved))
  db.offline = [roots[0]]
  assert.throws(() => catalog.rebase(db, roots[0], roots[1] + '/folder'))
  const r = catalog.rebase(db, roots[0], moved)
  assert.equal(r.previous[0].path, moved + '/test.mov')
  assert.equal(r.moved[db.items[0].id], lib.keyOf(moved + '/test.mov'))
  assert.equal(db.items[0].path, roots[0] + '/test.mov')
})
test('cache limit removes oldest managed entries only and protects active media', async (t) => {
  const { dir } = await setup(t)
  const names = ['a', 'b', 'c'].map((k) => dir + '/' + k.repeat(32) + '.mp4')
  for (const [i, p] of names.entries()) {
    await fs.writeFile(p, '1234')
    await fs.utimes(p, 100 + i, 100 + i)
  }
  await fs.writeFile(dir + '/unrelated.mp4', 'preserve')
  const usage = await catalog.cacheInfo({ proxies: dir }, 8, names[0])
  assert.equal(usage.total, 8)
  await assert.rejects(fs.stat(names[1]), { code: 'ENOENT' })
  assert.equal(await fs.readFile(names[0], 'utf8'), '1234')
  assert.equal(await fs.readFile(dir + '/unrelated.mp4', 'utf8'), 'preserve')
})
test('local image categories are searchable without changing hand-authored tags', () => {
  const scene = concepts({
    hints: ['双人', '灰衣'],
    labels: ['office', 'indoor', 'cityscape'],
    text: 'Sample Text'
  })
  assert.ok(
    ['办公室', '室内', '城市', '双人', '灰衣', 'sample text'].every((s) => scene.search.includes(s))
  )
})
