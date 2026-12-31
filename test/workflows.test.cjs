const { test } = require('node:test')
const assert = require('node:assert/strict')
const Queries = require('../app/query.js')
test('every folder row opens exactly the files counted, even inside a filtered subtree', () => {
  const items = ['Day', 'Day/A', 'Day/A/take', 'Day/B', 'Day2'].map((name, i) => ({
    root: '/Reels',
    folder: '/Reels/' + name,
    path: '/Reels/' + name + '/test.mp4',
    size: i + 1,
    tags: [],
    rating: i % 2 ? 5 : 3,
    meta: { duration: i * 2 }
  }))
  // A separately opened movie in a parent of the scanned directory.
  items.push({ ...items[0], root: '/', folder: '/', path: '/loose.mov', individual: true })
  for (const patch of [
    {},
    { folder: '/Reels/Day' },
    { folder: '/Reels/Day', direct: true },
    { rating: 5 }
  ]) {
    for (const recursive of [false, true]) {
      const f = { ...Queries.defaultFilter(), ...patch }
      const filtered = Queries.query(items, f)
      const rows = Queries.storageRows(filtered, f, recursive, 'count')
      assert.ok(rows.length)
      for (const row of rows) {
        assert.ok(Queries.inFolder(row.p, f.folder))
        const opened = Queries.query(items, { ...f, ...Queries.folderScope(f, row.p, recursive) })
        assert.equal(row.count, opened.length, row.p)
        assert.equal(
          row.bytes,
          opened.reduce((n, x) => n + x.size, 0)
        )
        assert.equal(
          row.duration,
          opened.reduce((n, x) => n + x.meta.duration, 0)
        )
      }
    }
  }
})

test('retired filters cannot expose every item, and legacy annotations stay out of search', () => {
  const item = {
    folder: '/a',
    path: '/a/a.mov',
    tags: ['旅行'],
    review: { notes: [{ text: '旧记录' }] }
  }
  assert.equal(Queries.matches(item, { scope: 'notes' }, Date.now()), false)
  assert.equal(Queries.matches(item, { q: '旧记录' }, Date.now()), false)
  assert.equal(Queries.matches(item, { q: '旅行' }, Date.now()), true)
  assert.ok(!Object.hasOwn(Queries.scopes, 'notes'))
})
