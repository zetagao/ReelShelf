const tr = require('./locale.js')
const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const { keyOf, live, makeItem } = require('./library.cjs')
const proxyPath = (dir, item) => path.join(dir, keyOf(item.path + '|' + item.stamp) + '.mp4')
async function readProxy(dir, item) {
  if (!item || item.offline) return null
  const p = proxyPath(dir, item)
  try {
    const s = await fs.lstat(p)
    if (!s.isFile() || !s.size) return null
    return makeItem(p, dir, s)
  } catch {
    return null
  }
}
function convert(source, output, signal, progress) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      '/usr/bin/avconvert',
      ['--source', source, '--preset', 'Preset1920x1080', '--output', output, '--progress'],
      { signal, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const report = (chunk) => {
      const m = /(\d+(?:\.\d+)?)\s*%/.exec(String(chunk))
      if (m) progress(Math.floor(Number(m[1])))
    }
    child.stdout.on('data', report)
    child.stderr.on('data', report)
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(Error(tr('macOS 无法生成播放代理，请检查磁盘空间或使用系统播放器。')))
    )
  })
}
async function createProxy(dir, item, signal, progress, transcode = convert) {
  await live(item)
  if (await readProxy(dir, item)) return
  const tmp = path.join(dir, '.' + randomUUID() + '.mp4')
  try {
    await transcode(item.path, tmp, signal, progress)
    signal.throwIfAborted()
    await live(item)
    if (!(await fs.stat(tmp)).size) throw Error(tr('代理文件为空'))
    await fs.rename(tmp, proxyPath(dir, item))
  } finally {
    await fs.unlink(tmp).catch(() => {})
  }
}
module.exports = { createProxy, readProxy }
