const Queries = (() => {
  const defaultFilter = () => ({
    q: '',
    folder: '',
    scope: 'all',
    ext: '',
    codec: '',
    res: '',
    shape: '',
    duration: '',
    size: '',
    fps: '',
    rating: '',
    tag: '',
    order: 'mtime',
    asc: false
  })
  const inFolder = (p, r) => !r || r === '/' || p === r || p.startsWith(r + '/')
  const labels = typeof module !== 'undefined' ? require('./locale.js') : tr
  const scopes = labels.group({
    all: '所有视频',
    individual: '单独添加',
    recent: '最近添加',
    history: '播放历史',
    resume: '继续观看',
    fav: '我的收藏',
    invalid: '待检查',
    offline: '离线素材'
  })
  function matches(x, f, now) {
    const m = x.meta || {}
    if (!inFolder(x.folder, f.folder) || (f.direct && f.folder && x.folder !== f.folder)) return false
    if (
      (f.scope === 'individual' && !x.individual) ||
      (f.scope && !Object.hasOwn(scopes, f.scope)) ||
      (f.scope === 'fav' && !x.fav) ||
      (f.scope === 'recent' && x.added < now - 604800000) ||
      (f.scope === 'history' && !x.last) ||
      (f.scope === 'resume' && !(x.position > 0)) ||
      (f.scope === 'invalid' && !m.invalid) ||
      (f.scope === 'offline' && !x.offline)
    )
      return false
    if (
      (f.ext && x.ext !== f.ext) ||
      (f.tag && !x.tags.includes(f.tag)) ||
      (f.rating && x.rating < +f.rating) ||
      (f.codec && m.codec !== f.codec)
    )
      return false
    const size = Math.max(m.width, m.height)
    if (
      (f.res === '4k' && !(size >= 3840)) ||
      (f.res === 'hd' && !(size >= 1920 && size < 3840)) ||
      (f.res === 'sd' && !(size > 0 && size < 1920))
    )
      return false
    if (
      (f.shape === 'portrait' && !(m.width < m.height)) ||
      (f.shape === 'landscape' && !(m.width > m.height)) ||
      (f.shape === 'square' && !(m.width && m.width === m.height))
    )
      return false
    if (
      (f.duration === 'short' && !(m.duration > 0 && m.duration < 60)) ||
      (f.duration === 'medium' && !(m.duration >= 60 && m.duration < 1800)) ||
      (f.duration === 'long' && !(m.duration >= 1800))
    )
      return false
    if ((f.size && x.size < Number(f.size) * 1e9) || (f.fps && !(m.fps >= Number(f.fps) - 0.12)))
      return false
    if (f.q) {
      const text = [x.path, x.ext, m.codec, ...x.tags].join(' ').normalize('NFC').toLowerCase()
      if (
        !f.q
          .normalize('NFC')
          .toLowerCase()
          .trim()
          .split(/\s+/)
          .every((q) => text.includes(q))
      )
        return false
    }
    return true
  }
  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
  function query(items, f) {
    const now = Date.now(),
      k = f.order
    return items
      .filter((x) => matches(x, f, now))
      .sort((a, b) => {
        const diff =
          k === 'name'
            ? collator.compare(a.name, b.name)
            : ((a[k] ?? a.meta?.[k]) || 0) - ((b[k] ?? b.meta?.[k]) || 0)
        return diff * (f.asc ? 1 : -1) || collator.compare(a.path, b.path)
      })
  }
  function compareFolders(a, b, order = 'bytes') {
    return b[order] - a[order] || collator.compare(a.p, b.p)
  }
  function tree(items, roots) {
    const nodes = new Map(),
      direct = new Map()
    const node = (p) => ({
      p,
      name: p.split('/').pop() || 'Macintosh HD',
      bytes: 0,
      count: 0,
      duration: 0,
      children: []
    })
    for (const p of roots) nodes.set(p, node(p))
    for (const x of items) {
      if (!direct.has(x.folder)) direct.set(x.folder, node(x.folder))
      const d = direct.get(x.folder)
      d.bytes += x.size
      d.count++
      d.duration += x.meta?.duration || 0
      let p = x.folder
      while (inFolder(p, x.root)) {
        if (!nodes.has(p)) nodes.set(p, node(p))
        if (p === x.root || p === '/') break
        p = p.slice(0, p.lastIndexOf('/')) || '/'
      }
    }
    // Roll up each folder once, including separately opened files whose folder
    // happens to be an ancestor of another source. Never enumerate siblings.
    for (const d of direct.values()) {
      let p = d.p
      while (true) {
        const n = nodes.get(p)
        if (n) {
          n.bytes += d.bytes
          n.count += d.count
          n.duration += d.duration
        }
        if (p === '/') break
        p = p.slice(0, p.lastIndexOf('/')) || '/'
      }
    }
    for (const n of nodes.values())
      if (!roots.includes(n.p)) nodes.get(n.p.slice(0, n.p.lastIndexOf('/')) || '/')?.children.push(n)
    for (const n of nodes.values()) n.children.sort((a, b) => collator.compare(a.name, b.name))
    return { nodes, direct: [...direct.values()].sort(compareFolders) }
  }
  function storageRows(filtered, filter, recursive, order) {
    const { nodes, direct } = tree(filtered, [])
    const rows = recursive ? [...nodes.values()].filter((n) => inFolder(n.p, filter.folder)) : direct
    return rows.sort((a, b) => compareFolders(a, b, order))
  }
  function folderScope(filter, folder, recursive) {
    return { folder, direct: !recursive || !!(filter.folder && filter.direct) }
  }
  return {
    defaultFilter,
    scopes,
    matches,
    query,
    tree,
    inFolder,
    compareFolders,
    storageRows,
    folderScope
  }
})()
if (typeof module !== 'undefined') module.exports = Queries
