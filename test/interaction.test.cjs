const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const lib = require('../app/library.cjs')
const Playback = require('../app/playtime.js')
const Selection = require('../app/workspace.js')
const Queries = require('../app/query.js')

test('Shift and file previews use visible groups, even when library order differs', () => {
  const items = ['a', 'hidden1', 'hidden2', 'b', 'c', 'd'].map((id, i) => ({
    id,
    size: i < 4 ? 800 : 400
  }))
  const byId = new Map(items.map((x) => [x.id, x]))
  const groups = Selection.groups(
    [
      ['d', 'c'],
      ['a', 'b']
    ],
    items,
    byId,
    false
  )
  const rows = groups.flat()
  assert.deepEqual(
    rows.map((x) => x.id),
    ['a', 'b', 'd', 'c']
  )
  assert.deepEqual(Selection.range(rows, 'a', 'b'), ['a', 'b'])
  assert.deepEqual(Selection.range(rows, 'c', 'b'), ['b', 'd', 'c'])
  assert.deepEqual(Selection.range(rows, 'missing', 'c'), ['c'])
  assert.deepEqual(Selection.range(rows, 'a', 'missing'), [])
  assert.deepEqual([...Selection.visible(rows, ['c', 'b', 'hidden2', 'b', 'hidden1'])], ['c', 'b'])
})
test('duplicate filter exposes every member of a matching group and no missing rows', () => {
  const items = ['1', '2', '3', '4', '5'].map((id) => ({ id, size: 40 }))
  const index = new Map(items.map((x) => [x.id, x]))
  const groups = [
    ['1', '2', '3'],
    ['4', '5']
  ]
  assert.deepEqual(Selection.groups(groups, [items[1]], index, false), [items.slice(0, 3)])
  index.delete('4')
  assert.deepEqual(Selection.groups(groups, [items[4]], index, true), [])
  assert.deepEqual(Selection.groups(groups, [], index, false), [])
})
test('jump input accepts time, seconds and one-based frame numbers, rejects invalid destinations', () => {
  for (const code of ['00:00:03:12', '00：00：03：12', '3.5', '#85'])
    assert.equal(Playback.parseTime(code, 24, 4), 3.5)
  assert.equal(Playback.parseTime('2:04', 24, 200), 124)
  assert.equal(Playback.parseTime('01:02:03', 30, 4000), 3723)
  for (const code of [
    null,
    '',
    'abc',
    '#0',
    '-1',
    '12:67',
    '0:00:00:24',
    '0:00:60:00',
    'Infinity',
    '1:00:00',
    '#97',
    '4'
  ]) {
    assert.equal(Playback.parseTime(code, 24, 4), null)
  }
  assert.equal(Playback.parseTime('1', 0, 4), null)
  assert.equal(Playback.parseTime('1', 24, NaN), null)
})
test('search combines name, tag, folder depth and star rating', () => {
  const item = { id: '2', rating: 5, tags: ['高光稍亮'], folder: '/a/b', path: '/a/b/Summit_v02.mov' }
  const filter = { ...Queries.defaultFilter(), q: 'SUMMIT 高光', folder: '/a', rating: 4 }
  assert.deepEqual(Queries.query([item], filter), [item])
  assert.deepEqual(Queries.query([item], { ...filter, direct: true }), [])
  assert.deepEqual(Queries.query([item], { ...filter, direct: true, folder: '/a/b' }), [item])
  assert.deepEqual(Queries.query([{ ...item, tags: [] }], filter), [])
})

async function temp(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'reel-interaction-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  for (const name of ['one.MOV', 'two.mp4']) await fs.writeFile(path.join(root, name), 'sample ' + name)
  const { items } = await lib.scan([root])
  return { items, root }
}
test('single-clip rename preserves exact extension, notes, media content, and selection metadata', async (t) => {
  const { items, root } = await temp(t)
  const x = items.find((x) => x.ext === 'MOV')
  Object.assign(x, {
    fav: true,
    tags: ['keep'],
    rating: 5,
    position: 4.5,
    review: { notes: [{ text: '确认', t: 2 }], start: 2, end: 4, loop: true }
  })
  const [{ dest }] = await lib.plan([x], 'rename', { prefix: '镜头 01 · 已确认', numbered: false })
  assert.equal(dest, path.join(root, '镜头 01 · 已确认.MOV'))
  const moved = await lib.relocate(x, dest)
  const rescanned = await lib.scan([root], [moved])
  const y = rescanned.items.find((x) => x.path === dest)
  assert.deepEqual(y.review, x.review)
  assert.equal(y.position, x.position)
  assert.equal(y.fav, true)
  assert.deepEqual(y.tags, ['keep'])
  assert.equal(y.rating, 5)
  assert.equal(await fs.readFile(y.path, 'utf8'), 'sample one.MOV')
})
test('replacing a video at the same path invalidates its cached media version', async (t) => {
  const { items, root } = await temp(t)
  const x = items[0]
  x.meta = { width: 12, duration: 3 }
  await fs.writeFile(x.path, 'another file with different content')
  const { items: next } = await lib.scan([root], items)
  const same = next.find((y) => y.id === x.id)
  assert.notEqual(same.stamp, x.stamp)
  assert.equal(same.meta, undefined)
  await assert.rejects(lib.live(x), /已变化/)
})
test('unsafe, stale, conflicting or unnumbered batches are refused before any mutation', async (t) => {
  const { items } = await temp(t)
  const x = items.find((x) => x.ext === 'MOV')
  await assert.rejects(lib.plan([x], 'rename', { prefix: 'one', numbered: false }), /没有变化/)
  await assert.rejects(lib.plan(items, 'rename', { prefix: '镜头', numbered: false }))
  await assert.rejects(lib.plan(items, 'rename', { prefix: '镜头', start: Number.MAX_SAFE_INTEGER }))
  await assert.rejects(lib.plan([{ ...x, offline: true }], 'trash'), /离线/)
  for (const prefix of ['/', 'a:b', '  ', '.hidden', 'a\n', '太长了'.repeat(40)])
    await assert.rejects(lib.plan([x], 'rename', { prefix, numbered: false }))
  assert.equal(await fs.readFile(x.path, 'utf8'), 'sample one.MOV')
})
test('individually opened files are isolated and merge safely into a directory library', async (t) => {
  const { items, root } = await temp(t)
  const x = items[0],
    opts = [x.path, x.path]
  const single = await lib.scan([], [], undefined, undefined, [], opts)
  assert.deepEqual(single.files, [x.path])
  assert.deepEqual(
    single.items.map((i) => i.name),
    [x.name]
  )
  assert.equal(single.items[0].individual, true)
  single.items[0].review = { notes: [{ t: 1, text: '保留' }] }
  const absent = root + '/unmounted'
  await fs.rename(x.path, absent)
  const off = await lib.scan([], single.items, undefined, undefined, [], opts)
  assert.equal(off.items.length, 1)
  assert.equal(off.items[0].offline, true)
  await fs.rename(absent, x.path)
  const all = await lib.scan([root], off.items, undefined, undefined, [], opts)
  assert.equal(all.items.length, 2)
  assert.deepEqual(all.files, [])
  assert.ok(all.items.every((x) => !x.individual && !x.offline))
  assert.equal(all.items.find((y) => y.name === x.name).review.notes[0].text, '保留')
  assert.equal((await lib.scan([], all.items, undefined, undefined, [root], opts)).items.length, 0)
})
test('folder ties resolve in natural order independently of source ordering', () => {
  const rows = ['day100', 'day20', 'day4'].map((p) => ({ p, bytes: 10, duration: 5, count: 1 }))
  for (const key of ['bytes', 'duration', 'count']) {
    assert.deepEqual(
      [...rows].sort((a, b) => Queries.compareFolders(a, b, key)).map((x) => x.p),
      ['day4', 'day20', 'day100']
    )
  }
})
test('decomposed macOS filenames match composed search strings', () => {
  const x = { path: '/Café/Été.mov'.normalize('NFD'), tags: [] }
  assert.equal(Queries.matches(x, { q: 'café été' }, Date.now()), true)
})

test('ruler places major ticks on the same frame boundaries as the playhead', () => {
  const ticks = Playback.ruler(207, 1384, true)
  assert.deepEqual(ticks.slice(0, 3), [
    [0, true],
    [1, false],
    [2, false]
  ])
  assert.deepEqual(
    ticks
      .filter((t) => t[1])
      .slice(0, 4)
      .map((t) => t[0]),
    [0, 8, 16, 24]
  )
  assert.equal(ticks.at(-1)[0], 206)
  assert.deepEqual(Playback.ruler(0, 500, true), [])
  assert.deepEqual(Playback.ruler(120, 0, true), [])
  assert.deepEqual(Playback.ruler(0.3, 500, false), [[0, true]])
})
test('long clips keep a bounded, legible ruler across widths', () => {
  for (const w of [550, 950, 1400, 3840])
    for (const frames of [true, false]) {
      const units = 8 * 3600 * (frames ? 59.94 : 1)
      const ticks = Playback.ruler(units, w, frames)
      assert.ok(ticks.length > 1 && ticks.length <= w / 6 + 1)
      const majors = ticks.filter((t) => t[1])
      assert.ok(majors.length > 1)
      assert.ok((majors[1][0] / units) * w >= 48)
    }
})
