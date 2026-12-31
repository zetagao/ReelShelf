const tr = require('./locale.js')
const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  protocol,
  shell,
  nativeImage,
  session
} = require('electron')
const fs = require('node:fs'),
  f = fs.promises,
  path = require('node:path')
const { Worker } = require('node:worker_threads')
const { pathToFileURL } = require('node:url')
const { randomUUID } = require('node:crypto')
const lib = require('./library.cjs')
const drives = require('./drives.cjs')
const catalog = require('./catalog.cjs'),
  mediaTools = require('./local-media.cjs'),
  changes = require('./changes.cjs')
let folderDates = new Map(),
  watchErrors = new Set(),
  sweeping = false
async function periodicCheck() {
  if (busy || sweeping || (!db.roots.length && !db.files.length)) return
  sweeping = true
  try {
    const dates = folderDates,
      changed = await changes.changedSince(dates, db.roots, db.offline, db.errors)
    if (dates !== folderDates || busy) return
    for (const r of [...changed, ...watchErrors]) queue(r)
    if (!dirty && db.files.length) await rescan(db.roots, db.excluded, db.files, true)
  } finally {
    sweeping = false
  }
}
let backups,
  waves,
  prefs,
  paused = false,
  pausedResolve,
  branches = [],
  fullQueued = false,
  waveJob,
  protectedProxy = '',
  cacheTimer
const backupPath = () => path.join(app.getPath('userData'), 'backups')
const cacheDirs = () => ({ thumbs: cache, proxies, waves })
function scheduleTrim() {
  if (!db.cacheLimit || cacheTimer) return
  cacheTimer = setTimeout(() => {
    cacheTimer = null
    catalog.cacheInfo(cacheDirs(), db.cacheLimit * 1e9, protectedProxy).catch(() => {})
  }, 12000)
  cacheTimer.unref()
}
function resumeWork() {
  paused = false
  pausedResolve?.()
  pausedResolve = null
}
async function checkpoint() {
  if (paused)
    await new Promise((r) => {
      pausedResolve = r
    })
  controller.signal.throwIfAborted()
}
function autoBackup(force = false) {
  if (!store || !db.items.length) return
  const last = catalog.list(backups).find((s) => s.endsWith('-auto.json'))
  if (force || !last || Date.now() - Number(last.slice(0, 13)) > 86400000)
    catalog.backupFile(backups, db, 'auto')
}

const { createProxy, readProxy } = require('./proxy.cjs')
const { stream } = require('./media.cjs')
const smoke = !app.isPackaged && process.argv.includes('--smoke')
if (smoke) app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'reelshelf-test-')))
app.setName('ReelShelf')
if (!smoke) app.setPath('userData', path.join(app.getPath('appData'), 'ReelShelf'))
const languageFile = path.join(app.getPath('userData'), 'language.json')
ipcMain.on('language', (e) => {
  e.returnValue = tr.language()
})
function readLanguage() {
  const fallback =
    smoke || fs.existsSync(store) || app.getPreferredSystemLanguages()[0]?.startsWith('zh')
      ? 'zh-CN'
      : 'en'
  let saved
  try {
    saved = JSON.parse(fs.readFileSync(languageFile, 'utf8'))
  } catch {}
  tr.set(['zh-CN', 'en'].includes(saved) ? saved : fallback)
  if (!saved)
    try {
      lib.save(languageFile, fallback)
    } catch {}
}
function setLanguage(value) {
  if (!['zh-CN', 'en'].includes(value)) throw Error(tr('更改语言失败'))
  lib.save(languageFile, value)
  tr.set(value)
  installMenu()
  send('language', value)
  return value
}
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'reel',
    privileges: { standard: true, corsEnabled: true, secure: true, stream: true, supportFetchAPI: true }
  }
])
const page = pathToFileURL(path.join(__dirname, 'index.html')).href
let win,
  store,
  cache,
  proxies,
  busy = '',
  controller,
  debounce,
  dirty = false,
  saveTimer,
  worker,
  probeEpoch = 0,
  pending,
  watchers = [],
  writing = false
let db = {
    roots: [],
    driveIds: {},
    shelves: [],
    journal: [],
    cacheLimit: 0,
    files: [],
    revision: 0,
    items: [],
    groups: [],
    smart: [],
    excluded: [],
    updated: 0,
    errors: [],
    cloud: [],
    offline: [],
    checked: 0
  },
  index = new Map()
let activeTask = {}
function send(type, data) {
  if (type === 'task') activeTask = data
  if (win && !win.isDestroyed()) win.webContents.send('update', type, data)
  if (
    prefs &&
    !prefs.isDestroyed() &&
    ['language', 'task', 'pause', 'drives', 'library', 'notice'].includes(type)
  )
    prefs.webContents.send('update', type, type === 'library' ? null : data)
}
function persist() {
  clearTimeout(saveTimer)
  try {
    try {
      autoBackup()
    } catch {
      send('notice', tr('自动备份失败，请检查磁盘空间'))
    }
    lib.save(store, db)
  } catch {
    send('notice', tr('索引写入失败，请检查可用空间'))
  }
}
function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(persist, 900)
}
function rebuild() {
  index = new Map(db.items.map((x) => [x.id, x]))
}
function item(id) {
  const x = index.get(id)
  if (!x) throw Error(tr('素材已不在索引中'))
  return x
}
// Keep legacy fields in the on-disk index without exposing retired controls
// or turning a saved notes-only filter into an unfiltered library.
const activeSmart = () => db.smart.filter((s) => s.filter?.scope !== 'notes')
function libraryView() {
  const { journal, ...snapshot } = db
  return {
    ...snapshot,
    mountedDrives,
    smart: activeSmart(),
    items: db.items.map((x) => {
      if (!Object.hasOwn(x, 'review')) return x
      const { review, ...item } = x
      return item
    })
  }
}
function refresh() {
  rebuild()
  db.revision++
  persist()
  send('library', libraryView())
}
function idle() {
  if (busy) throw Error(tr('请等待当前任务完成'))
}
function begin(task) {
  idle()
  busy = task
  controller = new AbortController()
  send('task', { task })
}
function finish() {
  busy = ''
  resumeWork()
  controller = null
  send('task', {})
  if (dirty) scheduleScan()
  handleOpenRequests()
}
function queue(folder) {
  if (typeof folder === 'string') branches = lib.addRoot(branches, folder)
  else fullQueued = true
  dirty = true
  scheduleScan()
}
function scheduleScan() {
  clearTimeout(debounce)
  debounce = setTimeout(() => {
    if (busy || !dirty) return
    const targets = fullQueued ? null : branches
    branches = []
    fullQueued = false
    dirty = false
    rescan(db.roots, db.excluded, db.files, false, null, { targets }).catch((e) =>
      send('notice', e.message)
    )
  }, 1800)
}
function observe() {
  for (const w of watchers) w.close()
  watchers = []
  watchErrors.clear()
  if (smoke) return
  for (const root of db.roots) {
    if (db.offline.includes(root)) continue
    try {
      const w = fs.watch(root, { recursive: true }, (event, name) => {
        const parts = String(name || '').split('/')
        if (parts.some((p) => p.startsWith('.') || p === 'node_modules')) return
        const full = path.join(root, String(name || ''))
        if (
          lib.inside(full, path.join(app.getPath('home'), 'Library')) ||
          db.excluded.some((p) => lib.inside(full, p))
        )
          return
        if (event === 'rename' || !name || lib.formats.has(path.extname(name).slice(1).toLowerCase())) {
          const branch = changes.changedFolder(root, name, db.excluded)
          if (branch) queue(branch)
        }
      })
      w.on('error', () => {
        watchErrors.add(root)
        queue(root)
      })
      watchers.push(w)
    } catch {
      watchErrors.add(root)
    }
  }
}
function retainGroups(old) {
  db.groups = db.groups
    .map((g) =>
      g.filter(
        (id) => index.has(id) && !index.get(id).offline && index.get(id).stamp === old.get(id)?.stamp
      )
    )
    .filter((g) => g.length > 1)
  if (
    old.size !== index.size ||
    db.items.some((x) => old.get(x.id)?.stamp !== x.stamp || !!old.get(x.id)?.offline !== !!x.offline)
  )
    db.checked = 0
}
let mountedDrives = [],
  discovering,
  stopDrives
async function refreshDrives() {
  if (!discovering) {
    discovering = drives
      .discover()
      .then((next) => {
        if (JSON.stringify(next) !== JSON.stringify(mountedDrives)) {
          mountedDrives = next
          send('drives', next)
        }
        return next
      })
      .finally(() => {
        discovering = null
      })
  }
  return discovering
}
async function detectMountChange() {
  const before = mountedDrives
  const after = await refreshDrives()
  if (before !== after) {
    const sources = [...db.roots, ...db.files]
    const affected = (drive) => sources.some((p) => lib.inside(p, drive.mount))
    if (JSON.stringify(before.filter(affected)) !== JSON.stringify(after.filter(affected))) {
      for (const p of db.roots) if ([...before, ...after].some((d) => lib.inside(p, d.mount))) queue(p)
      if (db.files.some((p) => [...before, ...after].some((d) => lib.inside(p, d.mount)))) queue()
    }
  }
  return after
}
async function scanDrive({ mount, uuid }) {
  idle()
  const drive = (await refreshDrives()).find((d) => d.mount === mount && d.uuid === uuid)
  if (!drive) throw Error(tr('设备已断开或更换，请刷新外接盘列表'))
  if (db.driveIds[mount] && db.driveIds[mount] !== drive.uuid)
    throw Error(tr('当前是另一块同名磁盘，请先在 Finder 中为其改名'))
  if (db.excluded.some((p) => lib.inside(mount, p))) throw Error(tr('该磁盘已排除，请检查资料库设置'))
  const ok = await rescan(lib.addRoot(db.roots, mount), db.excluded, db.files, false, drive, {
    targets: [mount]
  })
  if (!ok) return null
  return db.items.filter((x) => lib.inside(x.path, mount) && !x.offline).length
}
async function volumes(items, roots) {
  const drives = new Map()
  for (const p of [...roots, ...items.map((x) => x.folder)]) {
    const mount = p.match(/^\/Volumes\/[^/]+/)?.[0] || '/'
    if (drives.has(mount)) continue
    try {
      const info = await f.statfs(mount)
      drives.set(mount, { mount, total: info.blocks * info.bsize, available: info.bavail * info.bsize })
    } catch {
      drives.set(mount, null)
    }
  }
  return [...drives.values()].filter(Boolean)
}
async function rescan(
  roots = db.roots,
  excluded = db.excluded,
  files = db.files,
  individualOnly = false,
  selectedDrive = null,
  { targets = null, relink = null } = {}
) {
  begin('scan')
  if (!individualOnly && !targets) {
    dirty = false
    branches = []
    fullQueued = false
  }
  const selectedPaths = individualOnly ? new Set(files) : null
  let last = 0
  try {
    // A missing disk (or a different disk with the same name) must not
    // replace the retained library. Only remember previously added volumes.
    const sources = new Set(roots)
    for (const p of individualOnly ? [...db.files, ...files] : files) sources.add(path.dirname(p))
    if (
      !selectedDrive &&
      (Object.keys(db.driveIds).length || Array.from(sources).some((r) => r.startsWith('/Volumes/')))
    )
      await refreshDrives()
    const { driveIds, unavailable } = drives.sourceState(sources, db.driveIds, mountedDrives)
    const progress = (data) => {
      if (Date.now() - last > 160) {
        last = Date.now()
        send('task', { task: 'scan', ...data })
      }
    }
    const dates = targets?.length
      ? new Map([...folderDates].filter(([p]) => !targets.some((t) => lib.inside(p, t))))
      : new Map()
    const onDirectory = (p, stat) => dates.set(p, changes.marker(stat))
    const report = targets?.length
      ? await changes.incremental(
          { ...db, roots, excluded },
          targets,
          progress,
          controller.signal,
          unavailable,
          checkpoint,
          onDirectory
        )
      : await lib.scan(
          individualOnly ? [] : roots,
          individualOnly
            ? db.items.filter((x) => selectedPaths.has(x.path))
            : relink?.previous || db.items,
          progress,
          controller.signal,
          excluded,
          files,
          unavailable,
          checkpoint,
          onDirectory
        )
    controller.signal.throwIfAborted()
    if (individualOnly) {
      // Opening a loose movie should not wait on a full scan of every drive.
      report.items = [...db.items.filter((x) => !selectedPaths.has(x.path)), ...report.items]
      report.files = lib.individualFiles([...db.files, ...report.files], roots, excluded)
      for (const key of ['errors', 'offline', 'cloud']) {
        report[key] = [...new Set([...db[key].filter((p) => !selectedPaths.has(p)), ...report[key]])]
      }
      report.dirs = db.dirs || 0
    }
    if (selectedDrive && report.offline.includes(selectedDrive.mount))
      throw Error(tr('无法读取外接盘，请检查连接并允许 ReelShelf 访问可移动宗卷'))
    if (Object.keys(driveIds).length) {
      const end = drives.sourceState(sources, driveIds, await refreshDrives())
      if (Array.from(sources).some((root) => unavailable.has(root) !== end.unavailable.has(root))) {
        dirty = true
        throw Error(tr('扫描期间磁盘连接已变化，已保留原索引'))
      }
    }
    const disks = await volumes(
      report.items.filter((x) => !x.offline),
      roots.filter((p) => !report.offline.includes(p))
    )
    controller.signal.throwIfAborted()
    const old = index
    for (const x of report.items) {
      const before = old.get(x.id)
      if (before?.stamp === x.stamp)
        Object.assign(x, before, { offline: !!x.offline, root: x.root, individual: x.individual })
    }
    if (relink) {
      const valid = new Set(report.items.filter((x) => !x.offline).map((x) => x.id))
      if (!Object.values(relink.moved).every((id) => valid.has(id)))
        throw Error(tr('新位置缺少原有视频，已保留原索引'))
      const priorMap = new Map(relink.previous.map((x) => [x.id, x]))
      for (const x of report.items)
        if (relink.matches.has(x.id)) {
          const prior = priorMap.get(x.id)
          if (x.size !== prior.size || Math.abs(x.mtime - prior.mtime) > 2000)
            throw Error(tr('文件大小或修改时间不同，已保留原索引'))
          for (const k of [
            'added',
            'tags',
            'rating',
            'fav',
            'position',
            'last',
            'vision',
            'poster',
            'review'
          ])
            if (Object.hasOwn(prior, k)) x[k] = prior[k]
        }
      db.smart = relink.smart
      catalog.remap(db, relink.moved)
    }
    if (!individualOnly) {
      folderDates = dates
      report.dirs = dates.size
    }
    catalog.reconcile(db, old, report.items)
    Object.assign(db, report, { roots, driveIds, excluded, disks, updated: Date.now() })
    rebuild()
    retainGroups(old)
    refresh()
    if (!individualOnly) observe()
    probeAll()
    return true
  } catch (e) {
    if (!controller.signal.aborted) throw e
  } finally {
    finish()
  }
}
function stopProbe() {
  probeEpoch++
  worker?.terminate()
  worker = null
}
function probeAll() {
  stopProbe()
  const epoch = probeEpoch,
    jobs = db.items.filter((x) => !x.meta && !x.offline)
  if (!jobs.length) return
  let pos = 0,
    batch = [],
    last = Date.now(),
    timer
  function step() {
    if (epoch !== probeEpoch) return
    if (Date.now() - last > 300 || pos === jobs.length) {
      send('meta', { batch, remaining: jobs.length - pos })
      batch = []
      last = Date.now()
      if (pos === jobs.length || pos % 200 === 0) persist()
    }
    if (pos === jobs.length) {
      stopProbe()
      return
    }
    if (!worker) {
      worker = new Worker(path.join(__dirname, 'probe.cjs'))
      worker.on('error', () => {
        if (epoch === probeEpoch) {
          clearTimeout(timer)
          stopProbe()
          send('notice', tr('读取素材参数失败，请重新扫描'))
        }
      })
    }
    const x = jobs[pos++]
    const done = (meta) => {
      clearTimeout(timer)
      if (epoch !== probeEpoch) return
      x.meta = meta
      batch.push([x.id, meta])
      step()
    }
    worker.once('message', done)
    timer = setTimeout(() => {
      if (epoch !== probeEpoch) return
      worker.removeListener('message', done)
      worker.terminate()
      worker = null
      done({ invalid: true })
    }, 15000)
    worker.postMessage(x.path)
  }
  step()
}
async function pick(multiple = false) {
  const result = await dialog.showOpenDialog(prefs?.isFocused() ? prefs : win, {
    title: multiple ? tr('选择要扫描的文件夹或磁盘') : tr('选择文件夹'),
    properties: ['openDirectory', ...(multiple ? ['multiSelections'] : ['createDirectory'])]
  })
  return Promise.all(result.filePaths.map((p) => f.realpath(p)))
}
async function checkDup() {
  begin('hash')
  try {
    let last = 0
    const { groups, errors } = await lib.duplicates(db.items, controller.signal, (p) => {
      if (Date.now() - last < 120 && p.done !== p.total) return
      last = Date.now()
      send('task', { task: 'hash', ...p })
    })
    db.groups = groups
    db.checked = Date.now()
    db.hashErrors = errors
    refresh()
    send(
      'notice',
      tr('核对完成，发现 ') +
        groups.length +
        tr.count(groups.length, ' 组重复素材') +
        (errors ? tr('，跳过 ') + errors + tr.count(errors, ' 个文件') : '')
    )
  } catch (e) {
    if (!controller.signal.aborted) throw e
  } finally {
    finish()
  }
}
function select(ids) {
  if (!Array.isArray(ids) || !ids.length) throw Error(tr('请选择素材'))
  return [...new Set(ids)].map(item)
}
async function preview({ ids, stamps, op, prefix, start, numbered }) {
  idle()
  pending = null
  const selected = select(ids)
  if (stamps && selected.some((x, i) => x.stamp !== stamps[i]))
    throw Error(tr('文件已变化，请关闭窗口并重新选择素材'))
  const target = op === 'move' ? (await pick())[0] : undefined
  if (op === 'move' && !target) return null
  if (target && db.excluded.some((r) => lib.inside(target, r)))
    throw Error(tr('目标位于排除目录，请先修改资料库设置'))
  const rows = await lib.plan(selected, op, { prefix, start, target, numbered })
  const token = randomUUID()
  const selectedIds = new Set(selected.map((x) => x.id))
  const allCopies = op === 'trash' && db.groups.some((g) => g.every((id) => selectedIds.has(id)))
  pending = { rows, op, target, token, allCopies }
  return {
    op,
    token,
    allCopies,
    rows: rows.map((r) => [r.item.path, r.dest]),
    target:
      target && selected.some((x) => !x.individual) && !db.roots.some((r) => lib.inside(target, r))
        ? target
        : undefined
  }
}
async function apply(token) {
  idle()
  if (!pending || token !== pending.token) throw Error(tr('预览已过期'))
  const { rows, op, target, allCopies, entry } = pending
  pending = null
  const operation = { id: randomUUID(), op, at: Date.now(), rows: [] }
  const verb = {
    undo: tr('撤销路径修改'),
    move: tr('移动'),
    rename: tr('重命名'),
    trash: tr('移到废纸篓')
  }[op]
  begin('write')
  let count = 0
  const movedIds = {}
  try {
    const choice = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: [tr('取消'), verb],
      defaultId: 0,
      cancelId: 0,
      message:
        (allCopies ? tr('选择中包含整组副本。') : '') +
        tr('确认') +
        verb +
        ' ' +
        rows.length +
        tr.count(rows.length, ' 个原文件？'),
      detail:
        op === 'trash'
          ? tr('文件将通过系统移入废纸篓，请确认保留了需要的版本。')
          : op === 'undo'
            ? rows
                .slice(0, 12)
                .map((r) => r.item.path + ' → ' + r.dest)
                .join('\n') +
              ('\n' + tr('共 ')) +
              rows.length +
              tr(' 条。遇到冲突会停止。')
            : tr('将更改磁盘上的文件路径。遇到冲突时停止，已完成的更改会保留。')
    })
    if (choice.response !== 1) return false
    writing = true
    stopProbe()
    catalog.backupFile(backups, db, 'restore')
    // Revalidate every entry after the confirmation. Do not start a batch
    // when a conflict is already known, even late in the preview.
    for (const { item: x, dest } of rows) {
      if (item(x.id).stamp !== x.stamp) throw Error(tr('文件已变化，请重新预览'))
      await lib.live(x)
      if (dest) {
        try {
          await f.lstat(dest)
          throw Error(tr('目标已存在：') + dest)
        } catch (e) {
          if (e.code !== 'ENOENT') throw e
        }
      }
    }
    for (const { item: x, dest } of rows) {
      if (item(x.id).stamp !== x.stamp) throw Error(tr('文件已更新，请重新预览'))
      await lib.live(x)
      if (op === 'trash') await shell.trashItem(x.path)
      else {
        const moved = await lib.relocate(item(x.id), dest)
        if (target && !x.individual) db.roots = lib.addRoot(db.roots, target)
        moved.root = db.roots.find((r) => lib.inside(dest, r)) || moved.folder
        index.set(moved.id, moved)
        movedIds[x.id] = moved.id
      }
      if (x.individual || entry?.rows.some((r) => r.to === x.path && r.wasIndividual)) {
        db.files = db.files.filter((p) => p !== x.path)
        if (dest) db.files.push(dest)
      }
      operation.rows.push({
        from: x.path,
        to: dest,
        wasIndividual: x.individual,
        stamp: dest ? index.get(movedIds[x.id]).stamp : x.stamp
      })
      if (entry) {
        const row = entry.rows.find((r) => r.to === x.path)
        row.restored = true
        entry.undone = entry.rows.every((r) => r.restored)
      }
      index.delete(x.id)
      send('task', { task: 'write', done: ++count, total: rows.length })
    }
    send('notice', tr('已完成 ') + count + tr(' 个文件的操作'))
    return { movedIds }
  } catch (e) {
    throw Error(tr('已完成 ') + count + tr(' 项，操作停止。') + e.message)
  } finally {
    if (writing) {
      writing = false
      if (operation.rows.length) db.journal = [operation, ...db.journal].slice(0, 30)
      catalog.remap(
        db,
        movedIds,
        new Set(operation.rows.filter((r) => !r.to).map((r) => lib.keyOf(r.from)))
      )
      db.items = [...index.values()]
      db.groups = db.groups
        .map((g) => g.map((id) => movedIds[id] || id).filter((id) => index.has(id)))
        .filter((g) => g.length >= 2)
      db.checked = 0
      db.files = lib.individualFiles(db.files, db.roots, db.excluded)
      const individual = new Set(db.files)
      for (const x of db.items) {
        x.individual = individual.has(x.path)
        x.root = db.roots.find((root) => lib.inside(x.path, root)) || x.folder
      }
      refresh()
      observe()
      probeAll()
      queue()
    }
    finish()
  }
}
const thumbPath = (x) =>
  path.join(cache, lib.keyOf(x.stamp + (x.poster != null ? '|' + x.poster : '')) + '.jpg')
function usableThumbnail(jpeg, x) {
  // Check the encoded pixels. On Retina the original NativeImage can report
  // the requested 480 × 270 even for a 1024 × 1024 generic document icon.
  const img = nativeImage.createFromBuffer(jpeg)
  if (img.isEmpty()) return false
  const { width, height } = img.getSize()
  if (width === height && (width > 540 || !x.meta?.width || x.meta.width !== x.meta.height)) return false
  return width >= 100 && height > 0
}
async function thumb(id) {
  const x = item(id),
    p = thumbPath(x)
  try {
    const cached = await f.readFile(p)
    if (x.poster != null || x.offline || process.platform !== 'darwin' || usableThumbnail(cached, x))
      return 'data:image/jpeg;base64,' + cached.toString('base64')
  } catch {}
  if (process.platform === 'darwin' && !x.offline) {
    try {
      await lib.live(x)
      const img = await nativeImage.createThumbnailFromPath(x.path, { width: 480, height: 270 })
      let jpeg = img.toJPEG(84)
      if (x.poster != null || !usableThumbnail(jpeg, x) || mediaTools.flat(img)) {
        const list = await mediaTools
          .pictures(x, x.poster != null ? [x.poster] : [0.2, 0.43, 0.66, 0.85])
          .catch(() => [])
        for (const { src } of list) {
          const data = Buffer.from(src.split(',')[1], 'base64')
          if (x.poster != null || !mediaTools.flat(nativeImage.createFromBuffer(data))) {
            jpeg = data
            break
          }
        }
      }
      if (x.poster != null || usableThumbnail(jpeg, x)) {
        await f.writeFile(p, jpeg)
        scheduleTrim()
        return 'data:image/jpeg;base64,' + jpeg.toString('base64')
      }
    } catch {}
  }
  return null
}
// An explicit file selection never grants a scan of its parent directory.
async function openLocations(paths, allowDirs = false) {
  idle()
  const directories = [],
    files = []
  for (const source of paths) {
    if (typeof source !== 'string' || !path.isAbsolute(source)) throw Error(tr('请选择本地视频或文件夹'))
    const p = await f.realpath(source),
      s = await f.lstat(p)
    if (db.excluded.some((r) => lib.inside(p, r)))
      throw Error(tr('此位置已排除，请先在资料库设置中取消排除'))
    if (allowDirs && s.isDirectory()) directories.push(p)
    else if (s.isFile() && lib.formats.has(path.extname(p).slice(1).toLowerCase())) files.push(p)
    else throw Error(tr('请选择视频文件') + (allowDirs ? tr('或文件夹') : '') + tr('，如 MOV、MP4。'))
  }
  if (!directories.length && !files.length) return []
  const ids = [...new Set(files.map(lib.keyOf))]
  if (!directories.length && ids.every((id) => index.has(id) && !index.get(id).offline)) {
    try {
      for (const id of ids) await lib.live(index.get(id))
      return ids
    } catch {}
  }
  const roots = directories.reduce(lib.addRoot, db.roots)
  const individualOnly =
    !directories.length && files.every((p) => !db.roots.some((r) => lib.inside(p, r)))
  const ok = await rescan(
    roots,
    db.excluded,
    individualOnly ? files : [...db.files, ...files],
    individualOnly
  )
  if (!ok) return []
  const ready = ids.filter((id) => index.has(id) && !index.get(id).offline)
  if (files.length && ready.length !== ids.length)
    send('notice', tr('部分视频不可用。请确认访问权限，或先下载云端文件。'))
  return ready
}
let rendererReady = false,
  requestedFiles = [],
  requestTimer,
  openingFiles = false
function handleOpenRequests() {
  if (!rendererReady || !requestedFiles.length || busy || openingFiles) return
  clearTimeout(requestTimer)
  requestTimer = setTimeout(async () => {
    if (!rendererReady || busy || openingFiles) return
    const files = requestedFiles.splice(0)
    openingFiles = true
    try {
      const ids = await openLocations(files)
      if (!rendererReady) requestedFiles.unshift(...files)
      else if (ids.length) send('openFiles', ids)
    } catch (e) {
      send('notice', e.message)
    } finally {
      openingFiles = false
      handleOpenRequests()
    }
  }, 150)
}
if (process.platform === 'darwin')
  app.on('open-file', (event, file) => {
    event.preventDefault()
    if (smoke) return
    requestedFiles.push(file)
    if (store && app.isReady() && !win) createWindow()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
    }
    handleOpenRequests()
  })

const prefURL = pathToFileURL(path.join(__dirname, 'preferences.html')).href
function preferences(section = 'locations') {
  if (prefs && !prefs.isDestroyed()) {
    prefs.show()
    prefs.webContents.send('update', 'section', section)
    return
  }
  const p = (prefs = new BrowserWindow({
    parent: win,
    width: 810,
    height: 570,
    minWidth: 720,
    minHeight: 480,
    title: tr('ReelShelf 设置'),
    backgroundColor: '#232323',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  }))
  p.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  p.webContents.on('will-navigate', (e) => e.preventDefault())
  p.once('ready-to-show', () => {
    if (!p.isDestroyed()) {
      p.show()
      p.webContents.send('update', 'section', section)
    }
  })
  p.on('closed', () => {
    prefs = null
  })
  p.loadURL(prefURL)
}
function resourceRoot(p) {
  if (!db.roots.some((r) => lib.inside(p, r)) || db.excluded.some((r) => lib.inside(p, r)))
    throw Error(tr('请选择已加入资料库的目录'))
  if (!db.roots.includes(p) && !db.items.some((x) => lib.inside(x.folder, p)))
    throw Error(tr('请选择已有视频的目录'))
  return p
}
async function relink(root) {
  idle()
  const to = (await pick())[0]
  if (!to) return
  idle()
  const r = catalog.rebase(db, root, to)
  r.matches = new Set(Object.values(r.moved))
  const answer = await dialog.showMessageBox(prefs || win, {
    type: 'question',
    buttons: [tr('取消'), tr('重新关联')],
    defaultId: 0,
    cancelId: 0,
    message: tr('将 ') + r.matches.size + tr.count(r.matches.size, ' 条离线记录关联到所选位置？'),
    detail: root + '\n→ ' + to + ('\n' + tr('按相对路径、大小和修改时间核对原记录，保留原片。'))
  })
  if (answer.response !== 1) return
  idle()
  catalog.backupFile(backups, db, 'restore')
  return rescan(r.roots, r.excluded, db.files, false, null, { relink: r })
}
async function restoreBackup(filename) {
  idle()
  const w = prefs || win
  let file
  if (filename) {
    if (!catalog.list(backups).includes(filename)) throw Error(tr('备份已过期'))
    file = path.join(backups, filename)
  } else {
    const { filePaths } = await dialog.showOpenDialog(w, {
      title: tr('选择可信的 ReelShelf 索引备份'),
      properties: ['openFile'],
      filters: [{ name: tr('ReelShelf 备份'), extensions: ['json'] }]
    })
    file = filePaths[0]
  }
  if (!file) return
  const stat = await f.lstat(file)
  if (!stat.isFile() || stat.size > 512e6) throw Error(tr('不是有效的索引文件'))
  const source = catalog.parseBackup(await f.readFile(file, 'utf8'))
  const decision = await dialog.showMessageBox(w, {
    type: 'warning',
    buttons: [tr('取消'), tr('备份现有索引并恢复')],
    defaultId: 0,
    cancelId: 0,
    message: tr('恢复 ') + source.items.length + tr.count(source.items.length, ' 条记录？'),
    detail:
      tr('将替换资料库、素材集与播放记录，保留原视频。只导入可信的备份。恢复后会重新扫描以下位置。') +
      '\n' +
      source.roots.join('\n') +
      ('\n' + tr('单独添加的视频 ')) +
      (source.files || []).length +
      tr.count((source.files || []).length, ' 条')
  })
  if (decision.response !== 1) return
  idle()
  catalog.backupFile(backups, db, 'restore')
  pending = null
  stopProbe()
  const revision = db.revision,
    cacheLimit = db.cacheLimit
  for (const k of Object.keys(db)) delete db[k]
  Object.assign(
    db,
    {
      revision,
      cacheLimit,
      journal: [],
      shelves: [],
      driveIds: {},
      files: [],
      excluded: [],
      offline: [],
      cloud: [],
      errors: [],
      smart: [],
      updated: 0,
      checked: 0
    },
    source
  )
  for (const x of db.items) x.offline = true
  refresh()
  observe()
  return rescan()
}
async function undoOperation(id) {
  idle()
  const entry = db.journal.find((j) => j.id === id)
  if (!entry || entry.op === 'trash' || entry.undone || entry.op === 'undo')
    throw Error(tr('该记录不能直接撤销'))
  const rows = entry.rows
    .filter((r) => !r.restored)
    .map((r) => {
      const x = item(lib.keyOf(r.to))
      if (x.stamp !== r.stamp || x.offline || db.excluded.some((p) => lib.inside(r.from, p)))
        throw Error(tr('视频已变化、位置已排除或不在线'))
      if (!r.wasIndividual && !x.individual && !db.roots.some((p) => lib.inside(r.from, p)))
        throw Error(tr('原目录已从资料库移除'))
      return { item: x, dest: r.from }
    })
  if (!rows.length) throw Error(tr('已恢复全部文件'))
  const token = randomUUID()
  pending = { token, op: 'undo', rows, entry }
  return apply(token)
}
async function analyzeScope(p) {
  idle()
  resourceRoot(p)
  begin('vision')
  let failed = 0,
    done = 0
  const jobs = db.items.filter((x) => !x.offline && !x.vision && lib.inside(x.path, p))
  const total = jobs.length
  try {
    send('task', { task: busy, done, total, location: p })
    for (const x of jobs) {
      await checkpoint()
      try {
        x.vision = await mediaTools.recognize(x, controller.signal)
      } catch {
        if (controller.signal.aborted) break
        failed++
      }
      done++
      if (done % 16 === 0) persist()
      send('task', { task: busy, done, total, location: p })
    }
  } catch (e) {
    if (!controller.signal.aborted) throw e
  } finally {
    refresh()
    finish()
  }
  send(
    'notice',
    tr('已分析 ') +
      (done - failed) +
      tr.count(done - failed, ' 条，跳过 ') +
      failed +
      tr(' 条，剩余 ') +
      (total - done) +
      tr.count(total - done, ' 条')
  )
  return { done, failed, total }
}
function contextMenu({ ids = [], folder, shelf, queue = false, current }) {
  const rows = []
  const add = (label, op, value, enabled = true) =>
    rows.push({ label, enabled, click: () => send('context', { op, ids, folder, shelf, value }) })
  if (folder) {
    resourceRoot(folder)
    const offline = db.offline.includes(folder)
    rows.push({
      label: tr('在 Finder 中显示'),
      enabled: !offline,
      click: () => shell.showItemInFolder(folder)
    })
    add(tr('仅扫描此位置'), 'branch')
    add(tr('将目录视频加入分组…'), 'collectFolder')
    add(tr('建立本地画面索引'), 'vision', null, !offline)
    if (offline && db.roots.includes(folder)) add(tr('重新关联位置…'), 'relink')
    add(tr('磁盘与设备…'), 'devices')
  } else if (!ids.length && shelf) {
    add(tr('重命名…'), 'renameSet')
    add(tr('删除分组…'), 'deleteSet')
  } else {
    const clips = select(ids)
    const first = clips[0],
      online = clips.every((x) => !x.offline)
    rows.push({
      label: tr('在 Finder 中显示'),
      enabled: !first.offline,
      click: () => api.reveal(first.id).catch((err) => send('notice', err.message))
    })
    add(ids.length > 1 ? tr('按选择顺序播放') : tr('播放'), 'play', null, online)
    add(tr('用 macOS 原生播放器打开'), 'native', null, !first.offline)
    if (queue) {
      add(tr('下一条播放'), 'next', null, first.id !== current)
      add(tr('从播放列表移除'), 'removeQueue')
    }
    rows.push({ type: 'separator' })
    add(tr('加入素材集或播放列表…'), 'collect')
    if (ids.length > 1) add(tr('将所选视频归为版本组…'), 'version')
    if (shelf) {
      const group = db.shelves.find((g) => g.id === shelf)
      add(group?.kind === 'version' ? tr('设为主要版本') : tr('设为分组封面'), 'cover')
      add(tr('从当前分组移除'), 'detach')
    }
    add(tr('查看胶片条 / 选择封面…'), 'strip', null, !first.offline)
    add(clips.every((x) => x.fav) ? tr('取消收藏') : tr('加入收藏'), 'fav', !clips.every((x) => x.fav))
    add(tr('添加标签…'), 'tag')
    if (!queue) {
      rows.push({ type: 'separator' })
      add(tr('重命名…'), 'rename', null, online)
      add(tr('移动到…'), 'move', null, online)
      add(tr('移到废纸篓…'), 'trash', null, online)
    }
  }
  Menu.buildFromTemplate(rows).popup({ window: win })
}
ipcMain.on('dragFiles', (event, ids) => {
  if (event.senderFrame?.url !== page || event.sender !== win?.webContents) return
  try {
    const files = select(ids).map((x) => {
      if (x.offline || !fs.lstatSync(x.path).isFile() || fs.realpathSync(x.path) !== x.path)
        throw Error(tr('素材离线或已变化'))
      return x.path
    })
    const icon = nativeImage.createFromNamedImage('NSMultipleDocuments')
    event.sender.startDrag({ files, file: files[0], icon })
  } catch {
    send('notice', tr('无法拖出，请检查文件是否在线'))
  }
})

const api = {
  setLanguage,
  contextMenu,
  preferences,
  relink,
  undoOperation,
  analyzeScope,
  searchVision: (q) => mediaTools.semantic(db.items, q),
  forgetVision: async (p) => {
    idle()
    resourceRoot(p)
    const response = await dialog.showMessageBox(prefs || win, {
      buttons: [tr('取消'), tr('清除画面索引')],
      defaultId: 0,
      cancelId: 0,
      message: tr('清除此目录的自动分类和画面文字？'),
      detail: p
    })
    if (response.response !== 1) return
    idle()
    for (const x of db.items) if (lib.inside(x.path, p)) delete x.vision
    refresh()
  },
  editShelf: (payload) => {
    if (busy !== 'vision') idle()
    const id = catalog.change(db, payload, index)
    refresh()
    return id
  },
  pauseWork: () => {
    if (!['vision', 'scan'].includes(busy)) return false
    if (paused) resumeWork()
    else paused = true
    send('pause', paused)
    return paused
  },
  scanBranch: (p) =>
    rescan(db.roots, db.excluded, db.files, false, null, { targets: [resourceRoot(p)] }),
  restoreBackup,
  backup: () => {
    idle()
    return catalog.backupFile(backups, db)
  },
  exportBackup: async () => {
    idle()
    const { filePath } = await dialog.showSaveDialog(prefs || win, {
      title: tr('导出资料库备份'),
      defaultPath: 'ReelShelf-' + new Date().toISOString().slice(0, 10) + '.json',
      filters: [{ name: tr('ReelShelf 备份'), extensions: ['json'] }]
    })
    if (!filePath) return
    if (!filePath.toLowerCase().endsWith('.json') || path.resolve(filePath) === store)
      throw Error(tr('请选择独立的 JSON 备份文件'))
    idle()
    lib.save(filePath, db)
    return true
  },
  info: async (section) => {
    // A large cache can contain thousands of files. Only enumerate it in the cache pane.
    const cache = !section || section === 'cache' ? await catalog.cacheInfo(cacheDirs()) : null
    const roots = db.roots.map((p) => ({
      path: p,
      offline: db.offline.includes(p),
      count: 0,
      vision: 0
    }))
    for (const x of db.items) {
      const root = roots.find((r) => r.path === x.root)
      if (root) {
        root.count++
        if (x.vision) root.vision++
      }
    }
    const disks = (db.disks || []).map((d) => ({ ...d, count: 0, size: 0 }))
    for (const x of db.items) {
      const mount = x.path.match(/^\/Volumes\/[^/]+/)?.[0] || '/'
      const disk = disks.find((d) => d.mount === mount)
      if (disk && !x.offline) {
        disk.count++
        disk.size += x.size
      }
    }
    return {
      version: app.getVersion(),
      roots,
      excluded: db.excluded,
      disks,
      drives: mountedDrives,
      errors: db.errors.slice(0, 40),
      count: db.items.length,
      files: db.files.length,
      limit: db.cacheLimit,
      busy,
      activeTask,
      paused,
      cache,
      backups: catalog.list(backups),
      journal: db.journal.map((j) => ({ ...j, count: j.rows.length, rows: j.rows.slice(0, 100) }))
    }
  },
  openLocationsSettings: () => {
    prefs?.close()
    win?.focus()
    send('command', 'settings')
  },
  cacheLimit: async (n) => {
    if (![0, 1, 2, 5, 10, 20, 50].includes(n)) throw Error(tr('请选择缓存容量'))
    idle()
    db.cacheLimit = n
    persist()
    if (n) await catalog.cacheInfo(cacheDirs(), n * 1e9, protectedProxy)
  },
  clearWaves: () => catalog.cacheInfo({ waves }, 0),
  nativePlay: ({ id, start }) => mediaTools.nativePlay(item(id), start, (msg) => send('notice', msg)),
  frames: ({ id, ratios }) => mediaTools.pictures(item(id), ratios),
  waveform: async (id) => {
    waveJob?.abort()
    if (!id) return []
    const job = (waveJob = new AbortController())
    try {
      return await mediaTools.waveform(waves, item(id), job.signal)
    } finally {
      scheduleTrim()
    }
  },
  poster: async ({ id, ratio }) => {
    idle()
    const x = item(id)
    if (ratio == null) delete x.poster
    else {
      const [frame] = await mediaTools.pictures(x, [ratio])
      if (index.get(id) !== x) throw Error(tr('视频已更新，请重试'))
      await f.writeFile(
        thumbPath({ ...x, poster: ratio }),
        Buffer.from(frame.src.split(',')[1], 'base64')
      )
      if (index.get(id) !== x) throw Error(tr('视频已更新，请重试'))
      x.poster = ratio
      scheduleTrim()
    }
    refresh()
    return x.stamp
  },

  ready: () => {
    rendererReady = true
    handleOpenRequests()
  },
  openFiles: async () => {
    idle()
    const choice = await dialog.showOpenDialog(win, {
      title: tr('打开视频'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: tr('视频文件'), extensions: [...lib.formats] }]
    })
    return openLocations(choice.filePaths)
  },
  initial: () => ({ db: libraryView(), busy, platform: process.platform }),
  refreshDrives: detectMountChange,
  scanDrive,
  scan: () => rescan(),
  add: async (mode) => {
    idle()
    let paths =
      mode === 'home'
        ? [app.getPath('home')]
        : mode === 'common'
          ? ['desktop', 'documents', 'downloads', 'videos'].map((k) => app.getPath(k))
          : await pick(true)
    if (!paths.length) return
    if (paths.some((p) => db.excluded.some((r) => lib.inside(p, r))))
      throw Error(tr('此位置已排除，请先在资料库设置中取消排除'))
    const roots = paths.reduce(lib.addRoot, db.roots)
    await rescan(roots, db.excluded, db.files, false, null, { targets: paths })
  },
  drop: (paths) => openLocations(paths, true),
  remove: (root) =>
    rescan(
      db.roots.filter((r) => r !== root),
      db.excluded,
      db.files.filter((p) => p !== root)
    ),
  exclude: async () => {
    const [p] = await pick()
    if (!p) return
    if (!db.roots.some((r) => lib.inside(p, r)) || db.roots.includes(p))
      throw Error(tr('请选择扫描位置中的子目录。整项移除请使用扫描位置右侧的 ×。'))
    if (db.excluded.some((r) => lib.inside(p, r))) throw Error(tr('此目录已经排除'))
    const n = db.items.filter((x) => lib.inside(x.path, p)).length
    if (n) {
      const choice = await dialog.showMessageBox(win, {
        type: 'warning',
        buttons: [tr('取消'), tr('排除目录')],
        defaultId: 0,
        cancelId: 0,
        message: tr('排除这个目录及其中的 ') + n + tr.count(n, ' 条视频？'),
        detail: p + ('\n' + tr('将移除这些视频的索引、标签、评分和播放记录，原文件会保留。'))
      })
      if (choice.response !== 1) return
    }
    await rescan(db.roots, lib.addRoot(db.excluded, p))
  },
  include: (p) =>
    rescan(
      db.roots,
      db.excluded.filter((r) => r !== p)
    ),
  cancel: () => {
    if (['hash', 'scan', 'proxy', 'vision'].includes(busy)) {
      controller.abort()
      resumeWork()
    }
  },
  duplicates: checkDup,
  preview,
  apply,
  thumb,
  proxy: async (id) => {
    if (process.platform !== 'darwin') throw Error(tr('播放代理仅在 macOS 可用'))
    begin('proxy')
    try {
      await createProxy(proxies, item(id), controller.signal, (percent) =>
        send('task', { task: 'proxy', percent })
      )
      protectedProxy = (await readProxy(proxies, item(id)))?.path || ''
      scheduleTrim()
      return true
    } catch (e) {
      if (controller.signal.aborted) return false
      throw e
    } finally {
      finish()
    }
  },
  releaseProxy: () => {
    protectedProxy = ''
    scheduleTrim()
  },
  clearProxies: async () => {
    idle()
    if (protectedProxy) throw Error(tr('请先退出当前代理播放，再清理缓存'))
    for (const name of await f.readdir(proxies))
      if (/^[a-f0-9]{32}\.mp4$/.test(name)) await f.unlink(path.join(proxies, name))
  },
  cache: async ({ id, stamp, image }) => {
    if (
      item(id).stamp === stamp &&
      typeof image === 'string' &&
      image.length < 500000 &&
      image.startsWith('data:image/jpeg;base64,')
    ) {
      if (item(id).poster != null) return
      await f.writeFile(thumbPath(item(id)), Buffer.from(image.split(',')[1], 'base64'))
      scheduleTrim()
    }
  },
  clear: async () => {
    for (const name of await f.readdir(cache))
      if (/^[a-f0-9]{32}\.jpg$/.test(name)) await f.unlink(path.join(cache, name))
    send('clearThumbs')
  },
  reveal: async (id) => {
    const clip = item(id)
    if (clip.offline || !(await f.stat(clip.path).catch(() => null))?.isFile())
      throw Error(tr('找不到原文件，请连接磁盘或重新扫描'))
    shell.showItemInFolder(clip.path)
  },
  external: async (id) => {
    const x = item(id)
    await lib.live(x)
    const error = await shell.openPath(x.path)
    if (error) throw Error(error)
  },
  edit: ({ ids, kind, value }) => {
    if (writing) throw Error(tr('文件操作中'))
    const items = select(ids)
    if (!['fav', 'rating', 'addTag', 'removeTag', 'played'].includes(kind))
      throw Error(tr('不支持的资料库操作'))
    for (const x of items) {
      if (kind === 'fav') x.fav = !!value
      if (kind === 'rating') x.rating = Math.min(5, Math.max(0, Math.round(+value || 0)))
      if (kind === 'addTag' || kind === 'removeTag') {
        const tag = String(value).trim().slice(0, 36)
        if (tag)
          x.tags = kind === 'addTag' ? [...new Set([...x.tags, tag])] : x.tags.filter((t) => t !== tag)
      }
      if (kind === 'played') {
        x.position = Math.max(0, +value || 0)
        x.last = Date.now()
      }
    }
    scheduleSave()
    return items.map(({ id, fav, rating, tags, last, position }) => ({
      id,
      fav,
      rating,
      tags,
      last,
      position
    }))
  },
  saveSmart: ({ name, filter }) => {
    name = String(name).trim().slice(0, 50)
    if (!name || !filter || JSON.stringify(filter).length > 8000) throw Error(tr('请输入智能文件夹名称'))
    db.smart = [
      ...db.smart.filter((s) => s.name !== name || s.filter?.scope === 'notes'),
      { name, filter, id: randomUUID() }
    ]
    persist()
    return activeSmart()
  },
  dropSmart: (id) => {
    db.smart = db.smart.filter((s) => s.id !== id)
    persist()
    return activeSmart()
  },
  fullscreen: () => win.setFullScreen(!win.isFullScreen())
}
ipcMain.handle('call', async (e, cmd, payload) => {
  const pref = e.sender === prefs?.webContents && e.senderFrame?.url === prefURL
  const allowed = [
    'setLanguage',
    'info',
    'cacheLimit',
    'clear',
    'clearProxies',
    'clearWaves',
    'relink',
    'undoOperation',
    'scanBranch',
    'pauseWork',
    'cancel',
    'backup',
    'exportBackup',
    'restoreBackup',
    'openLocationsSettings',
    'analyzeScope',
    'forgetVision',
    'scanDrive',
    'refreshDrives',
    'exclude',
    'include',
    'add'
  ]
  if (
    (pref ? !allowed.includes(cmd) : e.senderFrame?.url !== page || e.sender !== win?.webContents) ||
    !Object.hasOwn(api, cmd)
  )
    throw Error(tr('无效的请求'))
  try {
    const value = await api[cmd](payload)
    return { value, revision: db.revision }
  } catch (e) {
    return { error: e.message }
  }
})
function installMenu() {
  const command = (label, accelerator, action) => ({
    label,
    accelerator,
    click: () => send('command', action)
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'ReelShelf',
        submenu: [
          { role: 'about', label: tr('关于 ReelShelf') },
          command(tr('设置…'), 'CmdOrCtrl+,', 'preferences'),
          {
            label: 'Language / 语言',
            submenu: [
              ['zh-CN', '简体中文'],
              ['en', 'English']
            ].map(([code, label]) => ({
              label,
              type: 'radio',
              checked: tr.language() === code,
              click: () => {
                try {
                  setLanguage(code)
                } catch {
                  installMenu()
                  send('notice', tr('更改语言失败'))
                }
              }
            }))
          },
          { type: 'separator' },
          { role: 'hide', label: tr('隐藏 ReelShelf') },
          { role: 'quit', label: tr('退出 ReelShelf') }
        ]
      },
      {
        label: tr('文件'),
        submenu: [
          command(tr('打开视频…'), 'CmdOrCtrl+Shift+O', 'openFiles'),
          command(tr('添加文件夹…'), 'CmdOrCtrl+O', 'add'),
          command(tr('重新扫描'), 'CmdOrCtrl+R', 'scan'),
          { role: 'close', label: tr('关闭') }
        ]
      },
      {
        label: tr('编辑'),
        submenu: ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map((role, i) => ({
          role,
          label: tr(['撤销', '重做', '剪切', '复制', '粘贴', '全选'][i])
        }))
      },
      {
        label: tr('显示'),
        submenu: [
          command(tr('显示 / 隐藏检查器'), 'CmdOrCtrl+I', 'info'),
          { role: 'togglefullscreen', label: tr('切换全屏') }
        ]
      },
      { label: tr('帮助'), submenu: [command(tr('快捷键'), 'CmdOrCtrl+/', 'help')] }
    ])
  )
}
function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#1c2026',
    title: 'ReelShelf',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 10, y: 12 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: true
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => {
    rendererReady = false
    win = null
  })
  win.on('enter-full-screen', () => send('full', true))
  win.on('leave-full-screen', () => send('full', false))
  win.loadURL(page)
  if (smoke)
    win.webContents.once('did-finish-load', () =>
      (process.argv.includes('--journey')
        ? require('../test/journey.cjs')
        : require('../test/smoke.cjs'))(win, app, api, dialog)
    )
}
if (!app.requestSingleInstanceLock()) app.quit()
else
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_, cb) => cb({ cancel: true })
    )
    store = path.join(app.getPath('userData'), 'library-v2.json')
    readLanguage()
    backups = backupPath()
    waves = path.join(app.getPath('userData'), 'waves')
    fs.mkdirSync(waves, { recursive: true })
    cache = path.join(app.getPath('userData'), 'thumbs')
    fs.mkdirSync(cache, { recursive: true })
    proxies = path.join(app.getPath('userData'), 'proxies')
    fs.mkdirSync(proxies, { recursive: true })
    proxies = await f.realpath(proxies)
    try {
      const saved = JSON.parse(fs.readFileSync(store, 'utf8'))
      if (!Array.isArray(saved?.items) || !Array.isArray(saved.roots)) throw Error(tr('无法识别索引'))
      Object.assign(db, saved)
    } catch (e) {
      if (e.code !== 'ENOENT') {
        let recovered = false
        try {
          for (const name of catalog.list(backups)) {
            let backup
            try {
              backup = catalog.parseBackup(await f.readFile(path.join(backups, name), 'utf8'))
            } catch {
              continue
            }
            const answer = await dialog.showMessageBox({
              type: 'warning',
              buttons: [tr('退出'), tr('保留原索引并恢复')],
              defaultId: 0,
              cancelId: 0,
              message: tr('索引无法读取，是否从最近备份恢复？'),
              detail:
                new Date(Number(name.slice(0, 13))).toLocaleString() +
                ' · ' +
                backup.items.length +
                tr(' 条视频。将保留无法读取的索引副本。')
            })
            if (answer.response === 1) {
              await f.copyFile(store, store + '.damaged-' + Date.now(), fs.constants.COPYFILE_EXCL)
              Object.assign(db, backup)
              recovered = true
            }
            break
          }
        } catch {}
        if (!recovered) {
          dialog.showErrorBox(
            tr('索引无法读取'),
            tr('为保护已有记录，已停止启动。请备份并检查 ') + store
          )
          store = null
          app.quit()
          return
        }
      }
    }
    try {
      autoBackup()
    } catch {
      send('notice', tr('自动备份失败，请检查磁盘空间'))
    }
    scheduleTrim()
    rebuild()
    protocol.handle('reel', async (req) => {
      const url = new URL(req.url)
      const x = index.get(url.pathname.slice(1))
      if (url.hostname === 'media' && url.searchParams.get('v') !== x?.stamp)
        return new Response(null, { status: 410 })
      return stream(
        url.hostname === 'media' ? x : url.hostname === 'proxy' ? await readProxy(proxies, x) : null,
        req
      )
    })
    installMenu()
    createWindow()
    if (process.platform === 'darwin' && !smoke) {
      stopDrives = drives.observe(() => detectMountChange().catch(() => {}))
      refreshDrives().catch(() => send('notice', tr('暂时无法识别外接盘，可通过“添加文件夹”选择设备')))
    }
    if (!smoke && (db.roots.length || db.files.length)) rescan().catch((e) => send('notice', e.message))
    if (!smoke) setInterval(() => periodicCheck().catch(() => {}), 300000).unref()
    app.on('activate', () => {
      if (!win) createWindow()
    })
  })
app.on('second-instance', () => {
  if (win) {
    win.restore()
    win.focus()
  } else if (app.isReady()) createWindow()
})
app.on('before-quit', (e) => {
  if (writing) {
    e.preventDefault()
    send('notice', tr('请等待文件操作完成'))
  } else if (store) {
    stopDrives?.()
    resumeWork()
    waveJob?.abort()
    controller?.abort()
    persist()
  }
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || smoke) app.quit()
})
