const tr = require('./locale.js')
const fs = require('node:fs')
const f = fs.promises
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const execFile = require('node:util').promisify(require('node:child_process').execFile)
const formats = new Set(
  'mov mp4 m4v mkv webm avi mts m2ts mxf mpg mpeg ts wmv flv 3gp ogv vob dv r3d braw m2v'.split(' ')
)
const ignored =
  /\.(?:app|photoslibrary|photolibrary|framework|bundle|fcpbundle|imovielibrary|backupdb|pkg|sparsebundle|plugin)$/i
const inside = (file, root) => file === root || file.startsWith(root === '/' ? '/' : root + '/')
function addRoot(roots, root) {
  if (roots.some((r) => inside(root, r))) return roots
  return [...roots.filter((r) => !inside(r, root)), root]
}
const keyOf = (p) => createHash('sha256').update(p).digest('hex').slice(0, 32)
function stamp(s) {
  return [s.dev, s.ino, s.birthtimeMs, s.mtimeMs, s.size].join(':')
}
function makeItem(p, root, s) {
  return {
    id: keyOf(p),
    path: p,
    root,
    name: path.basename(p),
    folder: path.dirname(p),
    ext: path.extname(p).slice(1).toUpperCase(),
    size: s.size,
    mtime: s.mtimeMs,
    birth: s.birthtimeMs,
    stamp: stamp(s),
    added: Date.now(),
    tags: [],
    rating: 0,
    fav: false,
    position: 0,
    last: 0
  }
}
async function live(item) {
  const s = await f.lstat(item.path)
  if (!s.isFile() || stamp(s) !== item.stamp || (await f.realpath(item.path)) !== item.path)
    throw Error(tr('文件已变化，请重新扫描'))
  return s
}
// Check macOS SF_DATALESS before opening placeholders. Only stat metadata.
async function placeholders(paths) {
  const skip = new Set()
  if (process.platform !== 'darwin') return skip
  for (let i = 0; i < paths.length; i += 80) {
    const batch = paths.slice(i, i + 80)
    try {
      const { stdout } = await execFile('/usr/bin/stat', ['-f', '%f', ...batch])
      stdout
        .trim()
        .split('\n')
        .forEach((flags, j) => {
          if (Number(flags) & 0x40000000) skip.add(batch[j])
        })
    } catch {
      if (batch.length === 1) skip.add(batch[0])
      else for (const p of batch) for (const q of await placeholders([p])) skip.add(q)
    }
  }
  return skip
}
function individualFiles(files, roots, excluded = []) {
  return [...new Set(files)].filter(
    (p) => !roots.some((r) => inside(p, r)) && !excluded.some((r) => inside(p, r))
  )
}
async function scan(
  roots,
  previous = [],
  progress = () => {},
  signal,
  excluded = [],
  filesOnly = [],
  unavailable = new Set(),
  checkpoint,
  onDirectory
) {
  // For individually selected clips never enumerate unselected siblings.
  const explicit = individualFiles(filesOnly, roots, excluded)
  const filesByFolder = new Map(),
    selectedPaths = new Set(explicit)
  for (const file of explicit) {
    const folder = path.dirname(file)
    if (!filesByFolder.has(folder)) filesByFolder.set(folder, [])
    filesByFolder.get(folder).push(file)
  }
  const byPath = new Map(previous.map((x) => [x.path, x]))
  const byStamp = new Map(previous.map((x) => [x.stamp, x]))
  const found = [],
    offline = [],
    errors = [],
    cloud = [],
    stale = []
  let dirs = 0
  for (const root of [...roots, ...filesByFolder.keys()]) {
    const individual = filesByFolder.get(root)
    let queue = [root]
    for (let i = 0; i < queue.length; i++) {
      signal?.throwIfAborted()
      if (checkpoint) await checkpoint()
      const dir = queue[i]
      let entries
      try {
        if (unavailable.has(root)) throw Error(tr('原磁盘未连接'))
        if (i === 0 && (await f.realpath(root)) !== root) throw Error(tr('目录已变化'))
        if (!individual && onDirectory) onDirectory(dir, await f.lstat(dir))
        entries = individual ? [] : await f.readdir(dir, { withFileTypes: true })
      } catch {
        errors.push(dir)
        if (dir === root) offline.push(root)
        stale.push(dir)
        continue
      }
      const files = individual ? [...individual] : []
      for (const d of entries) {
        if (d.name.startsWith('.') || d.isSymbolicLink()) continue
        const p = path.join(dir, d.name)
        if (excluded.some((x) => inside(p, x))) continue
        if (d.isDirectory()) {
          if (
            ignored.test(d.name) ||
            ['node_modules', 'Backups.backupdb'].includes(d.name) ||
            (dir === root && /^(?:System Volume Information|\$RECYCLE\.BIN)$/i.test(d.name)) ||
            p === '/Library' ||
            p === path.join(require('node:os').homedir(), 'Library') ||
            /^\/Users\/[^/]+\/Library$/.test(p) ||
            [
              '/System',
              '/private',
              '/usr',
              '/bin',
              '/sbin',
              '/dev',
              '/cores',
              '/opt',
              '/Applications'
            ].includes(p)
          )
            continue
          queue.push(p)
        } else if (d.isFile() && formats.has(path.extname(d.name).slice(1).toLowerCase())) files.push(p)
      }
      const placeholdersSet = await placeholders(files)
      for (let k = 0; k < files.length; k += 32) {
        signal?.throwIfAborted()
        if (checkpoint) await checkpoint()
        await Promise.all(
          files.slice(k, k + 32).map(async (p) => {
            if (placeholdersSet.has(p)) {
              cloud.push(p)
              stale.push(p)
              return
            }
            try {
              const s = await f.lstat(p)
              if (!s.isFile()) {
                errors.push(p)
                stale.push(p)
                return
              }
              const data = makeItem(p, root, s)
              const old = byPath.get(p)
              // macOS can assign a new device number when a disk is remounted.
              const prior =
                old &&
                old.stamp.split(':').slice(1).join(':') === data.stamp.split(':').slice(1).join(':')
                  ? old
                  : byStamp.get(data.stamp)
              if (prior)
                Object.assign(data, {
                  ...prior,
                  stamp: data.stamp,
                  path: p,
                  id: keyOf(p),
                  root,
                  folder: dir,
                  name: path.basename(p),
                  ext: data.ext,
                  offline: false
                })
              data.individual = !!individual
              found.push(data)
            } catch {
              errors.push(p)
              stale.push(p)
            }
          })
        )
      }
      if (!individual) dirs++
      if (dirs % 25 === 0 || files.length) progress({ dirs, count: found.length })
    }
  }
  const seenPaths = new Set(found.map((x) => x.path))
  const stalePaths = new Set(stale)
  for (const item of previous) {
    const individual = selectedPaths.has(item.path)
    const root = individual ? item.folder : roots.find((r) => inside(item.path, r))
    if (!root || seenPaths.has(item.path) || excluded.some((d) => inside(item.path, d))) continue
    let p = item.path
    while (true) {
      if (stalePaths.has(p)) {
        found.push({ ...item, root, individual, offline: true })
        break
      }
      if (p === root || p === path.dirname(p)) break
      p = path.dirname(p)
    }
  }
  return { items: found, offline, errors, cloud, dirs, files: explicit }
}
async function digest(p, signal) {
  const h = createHash('sha256')
  for await (const b of fs.createReadStream(p, { signal, highWaterMark: 1024 * 1024 })) h.update(b)
  return h.digest('hex')
}
async function duplicates(items, signal, progress = () => {}) {
  const sizes = new Map(),
    hashes = new Map()
  for (const x of items) if (!x.offline && x.size > 0) sizes.set(x.size, (sizes.get(x.size) || 0) + 1)
  const candidates = items.filter((x) => !x.offline && sizes.get(x.size) > 1)
  let done = 0,
    errors = 0
  for (const x of candidates) {
    signal?.throwIfAborted()
    try {
      await live(x)
      const hash = await digest(x.path, signal)
      await live(x)
      const group = hashes.get(hash) || []
      group.push(x.id)
      hashes.set(hash, group)
    } catch {
      signal?.throwIfAborted()
      errors++
    }
    progress({ done: ++done, total: candidates.length, errors })
  }
  return { groups: [...hashes.values()].filter((g) => g.length > 1), errors }
}
async function plan(items, op, options = {}) {
  if (!['move', 'rename', 'trash'].includes(op) || !items.length) throw Error(tr('无效的文件操作'))
  const { target, prefix = '', start = 1, numbered = true } = options
  if (
    op === 'rename' &&
    (typeof prefix !== 'string' ||
      !prefix.trim() ||
      (!numbered && items.length !== 1) ||
      /[\x00-\x1f/:]/.test(prefix) ||
      prefix.startsWith('.') ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !Number.isSafeInteger(start + (items.length - 1)))
  )
    throw Error(tr('请输入有效前缀和起始编号'))
  if (
    op === 'move' &&
    (!target || (await f.realpath(target)) !== target || !(await f.stat(target)).isDirectory())
  )
    throw Error(tr('目标目录无效'))
  const seen = new Set(),
    rows = []
  for (const [i, x] of items.entries()) {
    if (x.offline) throw Error(tr('包含离线文件'))
    await live(x)
    const dest =
      op === 'move'
        ? path.join(target, x.name)
        : op === 'rename'
          ? path.join(
              x.folder,
              prefix + (numbered ? String(i + start).padStart(3, '0') : '') + path.extname(x.path)
            )
          : null
    if (dest === x.path && op === 'rename') throw Error(tr('名称没有变化，请输入新名称'))
    if (dest) {
      const key = dest.normalize('NFC').toLowerCase()
      if (seen.has(key) || Buffer.byteLength(path.basename(dest)) > 255)
        throw Error(tr('目标名称重复或过长：') + dest)
      seen.add(key)
      try {
        await f.lstat(dest)
        throw Error(tr('目标已存在：') + dest)
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
      }
    }
    rows.push({ item: x, dest })
  }
  return rows
}
// link is exclusive. On non-linkable volumes, copy exclusively and verify
// the bytes before unlinking. On failure retain all recoverable copies.
async function relocate(x, dest) {
  await live(x)
  if ((await f.realpath(path.dirname(dest))) !== path.dirname(dest)) throw Error(tr('目标目录已变化'))
  try {
    await f.link(x.path, dest)
  } catch (e) {
    if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes(e.code)) throw e
    await f.copyFile(x.path, dest, fs.constants.COPYFILE_EXCL)
    if ((await digest(x.path)) !== (await digest(dest))) throw Error(tr('校验未通过，已保留原文件'))
    await f.utimes(dest, new Date(), new Date(x.mtime))
  }
  await live(x)
  const item = makeItem(dest, x.root, await f.lstat(dest))
  await f.unlink(x.path)
  return {
    ...x,
    ...item,
    added: x.added,
    fav: x.fav,
    last: x.last,
    tags: x.tags,
    rating: x.rating,
    position: x.position
  }
}
function save(file, data) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flush: true })
  fs.renameSync(tmp, file)
}
module.exports = {
  makeItem,
  inside,
  individualFiles,
  keyOf,
  addRoot,
  scan,
  live,
  plan,
  relocate,
  duplicates,
  save,
  formats
}
