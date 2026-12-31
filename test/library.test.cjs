const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
const { scan, addRoot, plan, relocate, duplicates, save, live } = require('../app/library.cjs')
const { query, tree, defaultFilter } = require('../app/query.js')
const { stream } = require('../app/media.cjs')
const { probe } = require('../app/probe.cjs')
async function setup(t) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'rs-test-')))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const root = dir + '/LibraryTest',
    sub = root + '/项目 <&>',
    other = dir + '/LibraryTest2'
  for (const d of [root, sub, other, root + '/.private', root + '/Test.app', root + '/Library'])
    await fs.mkdir(d)
  await fs.writeFile(root + '/shot1.MOV', 'abc')
  await fs.writeFile(sub + '/shot2.mp4', 'abc')
  await fs.writeFile(sub + '/shot3.mKv', 'abd')
  await fs.writeFile(sub + '/notes.txt', '123')
  for (const x of ['/.private', '/Test.app']) await fs.writeFile(root + x + '/skip.mov', 'x')
  await fs.symlink(root, sub + '/loop')
  await fs.symlink(sub + '/shot2.mp4', root + '/symlink.mov')
  return { dir, root, sub, other, items: (await scan([root])).items }
}
test('format selection, ignored bundles, cycles and overlapping roots', async (t) => {
  const { root, sub, other, items } = await setup(t)
  assert.equal(items.length, 3)
  assert.deepEqual(addRoot([sub, other], root), [other, root])
  assert.deepEqual(addRoot([root], sub), [root])
  assert.equal((await scan([root], items, undefined, undefined, [sub])).items.length, 1)
  const { nodes, direct } = tree(items, [root])
  assert.equal(nodes.get(root).bytes, 9)
  assert.equal(nodes.get(root).children[0].count, 2)
  assert.equal(
    direct.reduce((a, b) => a + b.bytes, 0),
    9
  )
})
test('metadata, favorites and tags survive rescans, disconnection and external rename', async (t) => {
  const { root, other, items } = await setup(t)
  Object.assign(items[0], { fav: true, tags: ['剪辑'], meta: { duration: 2 } })
  await fs.rename(items[0].path, root + '/changed.mov')
  const fresh = (await scan([root], items)).items
  assert.equal(fresh.find((x) => x.fav).name, 'changed.mov')
  await fs.rename(root, other + '/disk')
  const off = await scan([root], fresh)
  assert.equal(off.items.filter((x) => x.offline).length, 3)
  assert.deepEqual(off.offline, [root])
  await fs.rename(other + '/disk', root)
  const online = await scan([root], off.items)
  assert.equal(online.items.filter((x) => x.offline).length, 0)
  assert.deepEqual(online.items.find((x) => x.fav).tags, ['剪辑'])
  assert.equal((await scan([], online.items)).items.length, 0)
})
test('only equal file contents grouped; changed bytes and cancellation handled', async (t) => {
  const { items, root } = await setup(t)
  const { groups } = await duplicates(items)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].length, 2)
  assert(!groups[0].includes(items.find((x) => x.name === 'shot3.mKv').id))
  await fs.appendFile(items[0].path, 'X')
  assert.equal((await duplicates(items)).errors, 1)
  assert.equal((await duplicates(items)).groups.length, 0)
  const signal = AbortSignal.abort()
  await assert.rejects(duplicates(items, signal), /aborted/)
  await assert.rejects(scan([root], items, undefined, signal), /aborted/)
})
test('move and rename keep contents and annotations; no overwrite on races', async (t) => {
  const { items, other, root } = await setup(t)
  const x = items[0]
  x.tags = ['ok']
  x.fav = true
  x.rating = 5
  const [{ dest }] = await plan([x], 'rename', { prefix: '镜头_', start: 2 })
  assert.equal(dest, root + '/镜头_002.MOV')
  await fs.writeFile(dest, 'other')
  await assert.rejects(relocate(x, dest), /EEXIST/)
  assert.equal(await fs.readFile(dest, 'utf8'), 'other')
  await assert.rejects(plan([x], 'rename', { prefix: '镜头_', start: 2 }), /已存在/)
  await assert.rejects(plan([x], 'rename', { prefix: '../' }))
  await assert.rejects(plan([x], 'rename', { prefix: '.' }))
  await assert.rejects(plan([x], 'move', { target: root }), /已存在/)
  const rows = await plan([x], 'move', { target: other })
  const y = await relocate(x, rows[0].dest)
  assert.equal(await fs.readFile(y.path, 'utf8'), 'abc')
  assert.deepEqual(y.tags, ['ok'])
  assert.equal(y.rating, 5)
  assert(y.fav)
  await assert.rejects(fs.stat(x.path), /ENOENT/)
  const edited = await plan([y], 'trash')
  await fs.writeFile(y.path, 'modified')
  await assert.rejects(live(edited[0].item), /已变化/)
})
test('media supports full, HEAD, bounded, open and suffix ranges, rejects stale IDs', async (t) => {
  const {
    items: [x]
  } = await setup(t)
  const req = (range, method = 'GET') =>
    new Request('reel://media/' + x.id, { method, headers: range ? { Range: range } : {} })
  assert.equal(await (await stream(x, req())).text(), 'abc')
  assert.equal(await (await stream(x, req('bytes=0-1'))).text(), 'ab')
  assert.equal(await (await stream(x, req('bytes=-1'))).text(), 'c')
  assert.equal(await (await stream(x, req('bytes=1-'))).text(), 'bc')
  assert.equal((await stream(x, req('bytes=1-'))).headers.get('Content-Range'), 'bytes 1-2/3')
  assert.equal((await stream(x, req('bytes=99-'))).status, 416)
  assert.equal(await (await stream(x, req(null, 'HEAD'))).text(), '')
  assert.equal((await stream(null, req())).status, 404)
  await fs.writeFile(x.path, 'more')
  assert.equal((await stream(x, req())).status, 410)
})
test('smart filters, numeric sorting, accurate folder boundaries and persistence', async (t) => {
  const { items, sub, dir } = await setup(t)
  const x = items.find((x) => x.ext === 'MP4')
  Object.assign(x, {
    tags: ['季节'],
    rating: 4,
    fav: true,
    position: 1,
    meta: { width: 2160, height: 3840, fps: 59.94, duration: 21, codec: 'AVC' }
  })
  const filter = {
    ...defaultFilter(),
    folder: sub,
    q: '季节 shOT',
    shape: 'portrait',
    scope: 'fav',
    rating: '4',
    res: '4k',
    fps: 60,
    duration: 'short',
    codec: 'AVC'
  }
  assert.deepEqual(query(items, filter), [x])
  assert.deepEqual(query(items, { ...filter, folder: sub.slice(0, -1) }), [])
  assert.equal(query(items, { ...filter, scope: 'resume' }).length, 1)
  const file = dir + '/index.json'
  save(file, {})
  save(file, { items, filter })
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { items, filter })
})
test('invalid container marked for inspection', async (t) => {
  const { items } = await setup(t)
  assert.equal((await probe(items[0].path)).invalid, true)
})
test('aggregate and filter 20,000 records', () => {
  const a = Array.from({ length: 20000 }, (_, i) => ({
    path: '/footage/day' + (i % 100) + '/clip' + i,
    folder: '/footage/day' + (i % 100),
    root: '/footage',
    tags: [],
    size: 1000,
    mtime: i
  }))
  const { nodes, direct } = tree(a, ['/footage'])
  assert.equal(nodes.get('/footage').count, 20000)
  assert.equal(direct.length, 100)
  assert.equal(query(a, { ...defaultFilter(), folder: '/footage/day1' }).length, 200)
})
test('visual matching requires contrast, similar duration and three agreeing frames', () => {
  const { group, shortlist } = require('../app/similarity.js')
  const clip = (id, duration) => ({ id, meta: { duration } })
  const make = (v) => Array.from({ length: 4 }, () => [v, 10, 20, 182, 30, 80])
  const a = clip('a', 4),
    b = clip('b', 4.03),
    c = clip('c', 4.1),
    d = clip('d', 7)
  assert.deepEqual(shortlist([a, c, b, d]), [a, b, c])
  const samples = [a, b, c, d].map((x) => ({ x, frames: make(x === c ? 180 : 20) }))
  samples[1].frames[0] = make(180)[0]
  assert.deepEqual(group(samples), [['a', 'b']])
  for (const s of samples) s.frames = Array(4).fill([1, 1, 1, 1, 1, 1])
  assert.deepEqual(group(samples), [])
})
test('proxy cache only publishes complete outputs, preserves originals, reuses cache', async (t) => {
  const { readProxy, createProxy } = require('../app/proxy.cjs')
  const {
    items: [x],
    other
  } = await setup(t)
  assert.equal(await readProxy(other, x), null)
  const ctl = new AbortController()
  await assert.rejects(
    createProxy(other, x, ctl.signal, null, async (src, tmp) => {
      await fs.writeFile(tmp, 'partial')
      throw Error('conversion error')
    })
  )
  assert.deepEqual(await fs.readdir(other), [])
  await createProxy(other, x, ctl.signal, null, (src, tmp) => fs.writeFile(tmp, 'converted'))
  await createProxy(other, x, ctl.signal, null, () => {
    throw Error('should not be called')
  })
  const proxy = await readProxy(other, x)
  assert.equal(await fs.readFile(proxy.path, 'utf8'), 'converted')
  assert.equal(await fs.readFile(x.path, 'utf8'), 'abc')
})
