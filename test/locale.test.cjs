const { test } = require('node:test')
const assert = require('node:assert/strict')
const tr = require('../app/locale.js')
const queries = require('../app/query.js')
const fs = require('node:fs')
const path = require('node:path')
test('interface strings are covered in both languages', () => {
  const dir = path.join(__dirname, '../app')
  const keys = new Set()
  for (const name of fs
    .readdirSync(dir)
    .filter((f) => /\.(?:cjs|js|html)$/.test(f) && f !== 'locale.js')) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8')
    for (const m of source.matchAll(
      /(?:tr\(|tr\.count\([^,]+, |(?:title|placeholder|aria-label)=")(?:')?([^"'\n]*[一-龥][^"'\n]*)['"]/g
    ))
      keys.add(m[1])
  }
  assert.ok(keys.size > 600)
  try {
    for (const key of keys) assert.equal(tr(key), key)
    tr.set('en')
    for (const key of keys) assert.doesNotMatch(tr(key), /[一-龥]/u, key)
    assert.equal(queries.scopes.fav, 'Favorites')
    assert.equal(tr.count(1, ' 条视频'), ' clip')
    assert.equal(tr.count(0, ' 条视频'), ' clips')
    assert.throws(() => tr.set('fr'))
  } finally {
    tr.set('zh-CN')
  }
  assert.equal(queries.scopes.fav, '我的收藏')
})
