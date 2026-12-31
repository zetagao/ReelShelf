'use strict'
const $ = (id) => document.getElementById(id)
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
const icon = (name, size = 16) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  icons[name] +
  '</svg>'
const button = (action, i, title, cls = '', label = '', key = '') =>
  '<button class="' +
  cls +
  '" data-act="' +
  action +
  '" data-key="' +
  esc(key) +
  '" title="' +
  esc(title) +
  '" aria-label="' +
  esc(title) +
  '">' +
  (i ? icon(i) : '') +
  esc(label) +
  '</button>'
const textBtn = (action, i, title, cls = '', key = '') => button(action, i, title, cls, title, key)
const sep = '<span class="sep"></span>',
  spacer = '<span class="spacer"></span>'
const options = (obj, value) =>
  Object.entries(obj)
    .map(
      ([v, n]) =>
        '<option value="' +
        esc(v) +
        '" ' +
        (String(value) === v ? 'selected' : '') +
        '>' +
        esc(n) +
        '</option>'
    )
    .join('')
const base = (p) => p?.split('/').pop() || 'Macintosh HD'
const folderPath = (p) =>
  '<small class="folderPath" title="' + esc(p) + '"><bdi dir="ltr">' + esc(p) + '</bdi></small>'
// Version and take identifiers usually live at the end of the filename.
function clipName(name) {
  const stem = name.replace(/\.[^.]+$/, '')
  const suffix = stem.match(
    /(?:^|[_. -])(?:[vV]\d{1,5}|\d{1,6}|原速|原片|调色|成片|终版|定稿|修订|慢放|[Ff]inal)$/u
  )
  if (!suffix || suffix.index < 4) return esc(name)
  return (
    '<span class="nameStart">' +
    esc(name.slice(0, suffix.index)) +
    '</span><span class="nameVersion">' +
    esc(name.slice(suffix.index)) +
    '</span>'
  )
}
const bytes = (n) => {
  let i = 0
  while (n >= 1000 && i < 5) {
    n /= 1000
    i++
  }
  return (
    Number(n.toFixed(i === 0 || n >= 100 ? 0 : n >= 10 ? 1 : 2)) +
    ' ' +
    ['B', 'KB', 'MB', 'GB', 'TB', 'PB'][i]
  )
}
const pad = (n) => String(Math.floor(n)).padStart(2, '0')
function duration(n, full = false) {
  if (!Number.isFinite(n)) return '--:--'
  return (n >= 3600 || full ? pad(n / 3600) + ':' : '') + pad((n / 60) % 60) + ':' + pad(n % 60)
}
const date = (n, time = false) => {
  if (!n) return '—'
  const d = new Date(n)
  return (
    d.getFullYear() +
    '/' +
    pad(d.getMonth() + 1) +
    '/' +
    pad(d.getDate()) +
    (time ? ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : '')
  )
}
const resolution = (x) => (x.meta?.width ? x.meta.width + ' × ' + x.meta.height : '—')
const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0)
const mediaURL = (x) => 'reel://media/' + x.id + '?v=' + encodeURIComponent(x.stamp)
const selected = () => byId.get(active)
const current = () => byId.get(playerId)
const modes = tr.group({
  library: ['LayoutGrid', '素材库'],
  player: ['MonitorPlay', '播放室'],
  duplicates: ['Copy', '重复检测'],
  storage: ['ChartPie', '存储分析']
})
const scopes = {
  all: 'Library',
  individual: 'FileVideo',
  recent: 'Clock3',
  resume: 'CirclePlay',
  history: 'History',
  fav: 'Heart',
  invalid: 'FileWarning',
  offline: 'CloudOff'
}
const orders = tr.group({
  mtime: '修改日期',
  added: '添加日期',
  birth: '创建日期',
  name: '文件名称',
  size: '文件大小',
  duration: '视频时长',
  rating: '星级',
  last: '播放时间'
})
let db,
  byId = new Map(),
  mode = 'library',
  filter = Queries.defaultFilter(),
  smartId = '',
  filtered = [],
  active = '',
  playerId = '',
  task = {},
  remaining = 0
let chosen = new Set(),
  folded = new Set((localStorage.foldedGroups || '').split(',').filter(Boolean)),
  opened = new Set(),
  tagList = [],
  folderIndex,
  showFilter = false,
  showInfo = localStorage.info !== 'false',
  showSide = localStorage.side !== 'false',
  navTab = 'browse',
  folderQuery = '',
  scanningDrive = '',
  folderLimit = 100,
  showSpecs = localStorage.showSpecs !== 'false',
  showSize = localStorage.showSize === 'true',
  detailTab = 'Info',
  layout = localStorage.layout || 'grid',
  tile = Number(localStorage.tile) || 225,
  storageOrder = 'bytes',
  recursive = false
let toastTimer,
  thumbQueue = [],
  thumbBusy = 0,
  thumbs = new Map(),
  thumbWait = new Map(),
  virtualKey = '',
  scrollFrame = 0,
  anchor = '',
  hoverId = '',
  hoverX = 0,
  hoverTimer,
  hoverVideo,
  columns = 1
const toast = (msg) => {
  clearTimeout(toastTimer)
  $('toast').textContent = msg
  $('toast').hidden = false
  toastTimer = setTimeout(() => ($('toast').hidden = true), msg.length > 30 ? 5200 : 2700)
}
// IPC replies and pushed library snapshots travel on separate channels.
// A command may finish before its corresponding library revision is visible.
const revisionWaiters = new Set()
function acknowledgeRevision() {
  for (const entry of revisionWaiters) {
    if (entry.revision <= db.revision) entry.finish()
  }
}
async function syncRevision(revision) {
  if (!db || !(db.revision < revision)) return
  await new Promise((resolve) => {
    let timer
    const entry = {
      revision,
      finish() {
        clearTimeout(timer)
        revisionWaiters.delete(entry)
        resolve()
      }
    }
    revisionWaiters.add(entry)
    timer = setTimeout(entry.finish, 500)
  })
  if (db.revision < revision) {
    const current = await desktop.call('initial')
    if (current.error) throw Error(current.error)
    if (db.revision < current.revision) receive('library', current.value.db)
  }
}
async function call(cmd, data) {
  const result = await desktop.call(cmd, data)
  if (result.error) throw Error(result.error)
  if (!['initial', 'thumb', 'cache'].includes(cmd)) await syncRevision(result.revision)
  return result.value
}
function report(e) {
  if (!$('modal').open) return toast(e.message || String(e))
  let el = $('dialogError')
  if (!el) {
    el = document.createElement('p')
    el.id = 'dialogError'
    el.className = 'red'
    $('modal').querySelector('.body').append(el)
  }
  el.textContent = e.message || String(e)
  el.scrollIntoView({ block: 'nearest' })
}
function modal(title, html, actions = '') {
  $('modal').innerHTML =
    '<div class="bar"><strong id="modalTitle">' +
    esc(title) +
    '</strong>' +
    spacer +
    button('close', 'X', tr('关闭')) +
    '</div><div class="body">' +
    html +
    '</div>' +
    (actions ? '<div class="foot">' + actions + '</div>' : '')
  if (!$('modal').open) $('modal').showModal()
  else $('modal').querySelector('.bar button')?.focus()
  $('modal').querySelector('input')?.focus()
}
function settings() {
  const rows = (list, act) =>
    list
      .map(
        (p) =>
          '<div class="path"><span>' +
          esc(p) +
          '</span>' +
          button(
            act,
            '',
            act === 'remove' ? tr('移除索引，不删除原文件') : tr('取消排除'),
            'locationAction',
            act === 'remove' ? tr('移除…') : tr('取消排除'),
            p
          ) +
          '</div>'
      )
      .join('') || '<p>' + tr('暂无目录') + '</p>'
  modal(
    tr('管理扫描位置'),
    '<h3>' +
      tr('文件夹 · ') +
      db.roots.length +
      '</h3>' +
      rows(db.roots, 'remove') +
      '<div class="line">' +
      textBtn('add', 'FolderPlus', tr('添加文件夹'), 'solid') +
      textBtn('home', 'Laptop', tr('扫描个人目录'), 'solid') +
      ('</div><p class="hint">' +
        tr('移除或排除位置会清除相应的索引、标签、评分和播放记录。磁盘上的原文件会保留。') +
        '</p>') +
      (db.files.length
        ? '<h3>' + tr('单独添加的视频 · ') + db.files.length + '</h3>' + rows(db.files, 'remove')
        : '') +
      ('<h3>' + tr('排除的文件夹') + '</h3>') +
      rows(db.excluded, 'include') +
      textBtn('exclude', 'FolderMinus', tr('排除文件夹'), 'solid') +
      ('<h3>' + tr('上次扫描') + '</h3><p>') +
      date(db.updated, true) +
      ' · ' +
      (db.dirs || 0) +
      tr(' 个目录 · ') +
      db.cloud.length +
      tr(' 个云端占位文件 · ') +
      db.errors.length +
      (tr(' 项无法读取') + '</p>') +
      (db.errors.length
        ? '<div class="paths">' +
          db.errors.map(esc).join('<br>') +
          ('</div><p>' +
            tr('检查磁盘连接及「系统设置 → 隐私与安全性 → 文件与文件夹」中的访问权限。') +
            '</p>')
        : ''),
    textBtn('returnDevices', 'ArrowLeft', tr('磁盘与设备'), 'solid') +
      textBtn('close', 'Check', tr('完成'), 'primary')
  )
}
function help() {
  modal(
    tr('键盘快捷键'),
    Object.entries({
      '⌘ 1 / 2 / 3 / 4': tr('素材库、播放室、重复检测、存储分析'),
      '⇧ ⌘ O': tr('打开一个或多个视频'),
      '⌘ O': tr('添加文件夹'),
      '⌘ F': tr('搜索素材或筛选当前播放列表，支持全屏'),
      H: tr('切换纯净播放模式'),
      [tr('拖动缩略图')]: tr('把原文件拖到 Finder 或剪辑软件'),
      [tr('拖动文件名')]: tr('加入分组，或在组内调整顺序'),
      '⌘ R': tr('重新扫描'),
      '⌘ I': tr('切换检查器'),
      [tr('拖动 / 双击')]: tr('调整面板分隔线 / 还原默认宽度'),
      '⌘ A': tr('选择筛选结果'),
      [tr('⌘ 点击 / ⇧ 点击')]: tr('多选 / 连续选择'),
      [tr('空格 / 回车')]: tr('进入播放室、播放或暂停'),
      'J / K / L': tr('倒放、暂停、快放（重复按加速）'),
      '← / →': tr('前一帧、后一帧'),
      'Home / End': tr('第一帧、末帧'),
      '⇧ ← / ⇧ →': tr('后退、前进 5 秒'),
      '↑ / ↓': tr('上一条、下一条'),
      G: tr('跳转到指定时间'),
      R: tr('单条视频循环'),
      'M / F': tr('静音、全屏'),
      Esc: tr('清除搜索、退出全屏或返回上一页'),
      '?': tr('快捷键')
    })
      .map(([k, v]) => '<div class="short"><span>' + v + '</span><kbd>' + k + '</kbd></div>')
      .join('')
  )
}
function indexLibrary() {
  byId = new Map(db.items.map((x) => [x.id, x]))
  tagList = [...new Set(db.items.flatMap((x) => x.tags))].sort()
  folderIndex = Queries.tree(db.items, db.roots)
}
function recalc() {
  filtered = orderedItems()
  displayedGroups =
    mode === 'duplicates'
      ? Selection.groups(
          dupMode === 'visual' ? visualGroups : db.groups,
          filtered,
          byId,
          dupMode === 'visual'
        )
      : []
  displayedRows = displayedGroups.flat()
  if (mode !== 'player') {
    const rows = selectionOrder()
    if (!rows.some((x) => x.id === active)) active = rows[0]?.id || ''
    if (chosen.size) {
      chosen = Selection.visible(rows, chosen)
      if (chosen.size && !chosen.has(active)) active = [...chosen].at(-1)
    }
    if (anchor && !rows.some((x) => x.id === anchor)) anchor = ''
  }
  if (playerId && !current()) {
    unloadMovie()
    playerId = ''
    playerQueue = []
  }
}
function popupMenu(id, label, title, items) {
  return `<button popovertarget="${id}" title="${esc(title)}" aria-label="${esc(title)}">${label}${icon('ChevronDown', 12)}</button>
    <div popover id="${id}" class="popupMenu">${items}</div>`
}
function updateViewOptions() {
  const option = (act, flag, label) =>
    `<button data-act="${act}" aria-pressed="${flag}">${flag ? icon('Check', 14) : ''}${esc(label)}</button>`
  const player = mode === 'player'
  let items =
    option('side', showSide, player ? tr('播放列表') : tr('素材导航')) +
    option('info', showInfo, tr('检查器'))
  if (player)
    items +=
      '<hr>' +
      option('compact', compactQueue, tr('紧凑播放列表')) +
      option('wave', showWave, tr('音频波形')) +
      option('focusMode', focusMode, tr('纯净模式  H')) +
      '<hr>' +
      option('frames', timeScale === 'frames', tr('帧刻度')) +
      option('seconds', timeScale === 'seconds', tr('时间刻度')) +
      '<hr>' +
      textBtn('full', 'Maximize', tr('全屏'))
  else if (mode === 'library' && layout === 'grid')
    items +=
      '<hr>' +
      option('showSpecs', showSpecs, tr('分辨率与帧率')) +
      option('showSize', showSize, tr('文件大小')) +
      (db.shelves?.some((g) => g.kind === 'version')
        ? option('stackVersions', stacked, tr('堆叠同组版本'))
        : '')
  $('global').innerHTML =
    popupMenu('viewMenu', tr('视图选项'), tr('视图选项'), items) +
    button('openFiles', 'FileVideo', tr('打开视频  ⇧⌘O')) +
    button('help', 'Keyboard', tr('快捷键  ?')) +
    button('preferences', 'Settings', tr('设置  ⌘,'))
}
function header() {
  if (document.body.dataset.mode !== mode) $('toast').hidden = true
  document.body.dataset.mode = mode
  updateSearch()
  if (mode === 'player') {
    playerHeading()
    return
  }
  $('playerHeading').replaceChildren()
  $('tabs').innerHTML = Object.entries(modes)
    .map(([key, [, name]]) => textBtn('mode', '', name, mode === key ? 'current' : '', key))
    .join('')
  $('tabs').querySelector('.current')?.setAttribute('aria-current', 'page')
  Array.from($('tabs').children).forEach((btn, i) => {
    btn.title += '  ⌘' + (i + 1)
  })
  workspaceCaption()
}
function workspaceCaption() {
  const label = title()
  $('workspaceTitle').title = filter.folder || label
  $('workspaceTitle').innerHTML =
    '<span class="ellipsis">' +
    esc(label) +
    '</span><small>' +
    (mode === 'duplicates'
      ? displayedGroups.length + tr.count(displayedGroups.length, ' 组')
      : filtered.length + tr.count(filtered.length, ' 条')) +
    '</small>'
}
const shortScopes = tr.group({ recent: '近期', resume: '继续播放' })
const row = (act, key, i, n, count = '', on = false) =>
  '<button class="navrow ' +
  (on ? 'on' : '') +
  '" data-act="' +
  act +
  '" data-key="' +
  esc(key) +
  '" title="' +
  esc(n) +
  '">' +
  icon(i) +
  (act === 'scope' && tr.language() === 'en' && shortScopes[key]
    ? '<span class="fullLabel">' +
      esc(n) +
      '</span><span class="shortLabel">' +
      shortScopes[key] +
      '</span>'
    : '<span>' + esc(n) + '</span>') +
  '<small>' +
  count +
  '</small></button>'
function group(key, name, body, extra = '') {
  const canFold = !!body
  return (
    '<div class="group"><div class="gtitle">' +
    (canFold
      ? '<button data-act="fold" data-key="' +
        key +
        '" aria-expanded="' +
        !folded.has(key) +
        '">' +
        icon(folded.has(key) ? 'ChevronRight' : 'ChevronDown', 13) +
        name +
        '</button>'
      : '<span class="emptyGroupName">' + name + '</span>') +
    spacer +
    extra +
    '</div>' +
    (!folded.has(key) ? body : '') +
    '</div>'
  )
}
const driveRoot = (p) =>
  document.body.classList.contains('mac') &&
  (Object.hasOwn(db.driveIds || {}, p) || db.mountedDrives?.some((d) => d.mount === p))
function driveNavigation() {
  if (!document.body.classList.contains('mac')) return ''
  const sources = db.roots.filter(driveRoot)
  const rows =
    sources.map((p) => folder(folderIndex.nodes.get(p))).join('') +
    (db.mountedDrives || [])
      .filter((d) => !sources.includes(d.mount))
      .map((d) =>
        row(
          'scanDrive',
          d.mount,
          d.usb ? 'Usb' : 'HardDrive',
          base(d.mount),
          scanningDrive === d.mount ? tr('扫描中…') : tr('扫描')
        )
      )
      .join('')
  return group(
    'drives',
    tr('USB 与外接盘'),
    rows || '<p class="sidehint">' + tr('未检测到外接盘') + '</p>',
    button('refreshDrives', 'RefreshCw', tr('重新检测外接盘'))
  )
}
function folder(n, level = 0) {
  const open = opened.has(n.p),
    key = esc(n.p),
    drive = level === 0 && db.mountedDrives?.find((d) => d.mount === n.p),
    mismatch = drive && db.driveIds?.[n.p] && drive.uuid !== db.driveIds[n.p]
  return (
    '<div class="dir ' +
    (filter.folder === n.p ? 'on' : '') +
    '" style="padding-left:' +
    'min(' +
    (10 + level * 13) +
    'px, 30cqw, 94px)' +
    '">' +
    (n.children.length
      ? button(
          'expand',
          open ? 'ChevronDown' : 'ChevronRight',
          open ? tr('收起') : tr('展开'),
          'caret',
          '',
          n.p
        )
      : '<span class="caret"></span>') +
    '<button class="navrow" data-act="folder" data-key="' +
    key +
    '" title="' +
    (mismatch ? tr('检测到另一块同名磁盘。请接回原盘，或在 Finder 中给新盘改名。') : key) +
    ' · ' +
    bytes(n.bytes) +
    '">' +
    icon(
      mismatch || db.offline.includes(n.p)
        ? 'CloudOff'
        : level === 0
          ? drive?.usb
            ? 'Usb'
            : 'HardDrive'
          : open
            ? 'FolderOpen'
            : 'Folder'
    ) +
    '<span>' +
    esc(n.name) +
    '</span><small>' +
    (mismatch ? tr('同名盘 · ') : level === 0 && db.offline.includes(n.p) ? tr('离线 · ') : '') +
    n.count +
    '</small></button></div>' +
    (open && (level || !folded.has(driveRoot(n.p) ? 'drives' : 'folders'))
      ? n.children.map((c) => folder(c, level + 1)).join('')
      : '')
  )
}
function sidebar(follow = false) {
  $('side').hidden = !showSide
  if (!showSide) return
  const top = $('side').scrollTop
  $('side').onscroll = null
  releaseThumbs($('side'))
  if (mode === 'player') {
    const list = searchedQueue()
    $('side').innerHTML = playlistHeading(list) + '<div id="queue"></div>'
    if (!list.length && queueSearch) {
      $('queue').innerHTML =
        '<div class="noResults">' +
        icon('Search', 22) +
        tr('列表中没有匹配项') +
        textBtn('clearSearch', 'X', tr('清除搜索'), 'solid') +
        '</div>'
      return
    }
    document.body.classList.toggle('compactQueue', compactQueue)
    const rowHeight = compactQueue ? 42 : 64,
      queue = $('queue'),
      side = $('side'),
      i = list.findIndex((x) => x.id === playerId)
    let prev = -1,
      previousHeight = -1
    queue.style.height = list.length * rowHeight + 'px'
    const paintQueue = () => {
      const first = Math.max(0, Math.floor(side.scrollTop / rowHeight) - 4)
      if (prev === first && previousHeight === side.clientHeight) return
      previousHeight = side.clientHeight
      prev = first
      const slice = list.slice(first, first + Math.ceil(side.clientHeight / rowHeight) + 12)
      releaseThumbs(queue)
      queue.innerHTML =
        '<div style="position:absolute;left:0;right:0;top:' +
        first * rowHeight +
        'px">' +
        slice.map(playlistRow).join('') +
        '</div>'
      watchThumbs(queue)
    }
    side.scrollTop =
      follow &&
      i >= 0 &&
      (i * rowHeight < top ||
        (i + 1) * rowHeight + side.querySelector('.paneHead').offsetHeight > top + side.clientHeight)
        ? Math.max(0, (i - 2) * rowHeight)
        : top
    side.onscroll = paintQueue
    paintQueue()
    return
  }
  const tabs = Object.entries({ browse: tr('浏览'), smart: tr('智能文件夹'), tags: tr('标签') })
    .map(
      ([key, label]) =>
        '<button data-act="navTab" aria-pressed="' +
        (navTab === key) +
        '" data-key="' +
        key +
        '">' +
        label +
        '</button>'
    )
    .join('')
  const search =
    navTab === 'browse'
      ? '<label class="folderSearch">' +
        icon('Search', 13) +
        ('<input id="folderQuery" type="search" spellcheck="false" aria-label="' +
          tr('查找文件夹和分组') +
          '" placeholder="' +
          tr('文件夹和分组') +
          '" value="') +
        esc(folderQuery) +
        '"></label>'
      : ''
  const focused = document.activeElement === $('folderQuery')
  const cursor = $('folderQuery')?.selectionStart
  $('side').innerHTML =
    '<div class="paneHead"><div class="paneTitle">' +
    tr('本地资料库') +
    '</div>' +
    button('side', 'PanelLeftClose', tr('收起素材导航')) +
    '<div class="paneTabs">' +
    tabs +
    '</div>' +
    search +
    '</div>' +
    '<div id="navigation">' +
    navigation() +
    '</div>'
  watchThumbs($('side'))
  $('side').scrollTop = top
  if (focused && $('folderQuery')) {
    $('folderQuery').focus({ preventScroll: true })
    $('folderQuery').setSelectionRange(cursor, cursor)
  }
}
function navigation() {
  if (navTab === 'browse' && folderQuery.trim()) {
    const query = folderQuery.trim().toLocaleLowerCase()
    const matches = []
    for (const g of db.shelves || []) {
      if (!g.name.toLocaleLowerCase().includes(query)) continue
      const parent = findShelf(g.parent)
      matches.push(
        '<button class="folderMatch" data-act="shelf" data-key="' +
          esc(g.id) +
          '" title="' +
          esc(g.name) +
          '">' +
          icon(shelfIcons[g.kind], 14) +
          '<span><b class="ellipsis">' +
          esc(g.name) +
          '</b><small class="ellipsis">' +
          shelfLabels[g.kind] +
          (parent ? ' · ' + esc(parent.name) : '') +
          '</small></span><small>' +
          g.ids.length +
          '</small></button>'
      )
      if (matches.length > folderLimit) break
    }
    for (const node of folderIndex.nodes.values()) {
      if (matches.length > folderLimit) break
      if (!node.name.toLocaleLowerCase().includes(query)) continue
      matches.push(
        '<button class="folderMatch" data-act="folder" data-key="' +
          esc(node.p) +
          '" title="' +
          esc(node.p) +
          '">' +
          icon('Folder', 14) +
          '<span><b class="ellipsis">' +
          esc(node.name) +
          '</b>' +
          folderPath(node.p) +
          '</span><small>' +
          node.count +
          '</small></button>'
      )
      if (matches.length > folderLimit) break
    }
    if (matches.length > folderLimit)
      matches[folderLimit] = textBtn('moreFolders', 'ChevronDown', tr('显示更多结果'), 'subtle')
    return matches.join('') || '<p class="sidehint">' + tr('没有匹配的文件夹或分组') + '</p>'
  }
  const now = Date.now()
  if (navTab === 'browse')
    return (
      group(
        'main',
        tr('快捷访问'),
        Object.entries(scopes)
          .map(([k, i]) => {
            const count =
              k === 'all'
                ? db.items.length
                : db.items.filter((x) => Queries.matches(x, { scope: k }, now)).length
            if (!count && ['invalid', 'offline', 'individual'].includes(k)) return ''
            return row(
              'scope',
              k,
              i,
              Queries.scopes[k],
              count,
              !smartId &&
                !filter.shelf &&
                !filter.vision &&
                !filter.topic &&
                !filter.folder &&
                (!filter.tag || filter.scope !== 'all') &&
                filter.scope === k
            )
          })
          .join('')
      ) +
      driveNavigation() +
      group(
        'folders',
        tr('文件夹'),
        db.roots
          .filter((p) => !driveRoot(p))
          .map((p) => folder(folderIndex.nodes.get(p)))
          .join('') || textBtn('add', 'FolderPlus', tr('添加扫描目录'), 'subtle'),
        button('add', 'Plus', tr('添加扫描目录'))
      ) +
      shelfNav()
    )
  if (navTab === 'smart')
    return group(
      'smart',
      tr('智能文件夹'),
      db.smart
        .map(
          (s) =>
            '<div class="closable">' +
            row(
              'smart',
              s.id,
              'FolderSearch',
              s.name,
              db.items.filter((x) => Queries.matches(x, s.filter, now)).length,
              smartId === s.id
            ) +
            button('dropSmart', 'X', tr('移除智能文件夹'), '', '', s.id) +
            '</div>'
        )
        .join('') || textBtn('saveSmart', 'Plus', tr('保存当前筛选'), 'subtle'),
      button('saveSmart', 'Plus', tr('新建智能文件夹'))
    )
  return group(
    'tags',
    tr('标签'),
    tagList
      .map((t) =>
        row('tag', t, 'Tag', t, db.items.filter((x) => x.tags.includes(t)).length, filter.tag === t)
      )
      .join('') || '<p class="sidehint">' + tr('在检查器中为视频添加标签') + '</p>'
  )
}
const title = () =>
  getShelf()?.name ||
  tr(filter.topic) ||
  (filter.vision && tr('画面 · ') + filter.vision) ||
  db.smart.find((s) => s.id === smartId)?.name ||
  (filter.folder
    ? base(filter.folder) + (filter.direct ? tr(' · 仅本层') : '')
    : filter.tag && filter.scope === 'all'
      ? '# ' + filter.tag
      : Queries.scopes[filter.scope])
const customFilters = () =>
  ['ext', 'codec', 'res', 'shape', 'duration', 'size', 'fps', 'rating', 'tag'].filter((k) => filter[k])
    .length
function filterTools() {
  const panel = $('filter'),
    n = customFilters()
  panel.hidden = mode === 'player' || (!showFilter && !n)
  if (panel.hidden) {
    panel.innerHTML = ''
    return
  }
  const unique = (values) =>
    Object.fromEntries([...new Set(values.filter(Boolean))].sort().map((x) => [x, x]))
  const filterOptions = {
    ext: [tr('格式'), unique(db.items.map((x) => x.ext))],
    codec: [tr('编码'), unique(db.items.map((x) => x.meta?.codec))],
    res: [tr('分辨率'), { '4k': tr('4K 及以上'), hd: tr('全高清至 4K 以下'), sd: tr('低于全高清') }],
    shape: [tr('画幅'), { portrait: tr('竖屏'), landscape: tr('横屏'), square: tr('方形') }],
    duration: [
      tr('时长'),
      { short: tr('小于 1 分钟'), medium: tr('1 至 30 分钟'), long: tr('30 分钟及以上') }
    ],
    size: [tr('大小'), { 1: '≥ 1 GB', 5: '≥ 5 GB', 10: '≥ 10 GB' }],
    fps: [tr('帧率'), { 50: '≥ 50 fps', 60: '≥ 60 fps', 120: '≥ 120 fps' }],
    rating: [tr('评分'), { 1: tr('≥ 1 星'), 3: tr('≥ 3 星'), 4: tr('≥ 4 星'), 5: tr('5 星') }],
    tag: [tr('标签'), unique(tagList)]
  }
  panel.classList.toggle('collapsed', !showFilter)
  const clear = button('reset', 'X', tr('清除组合筛选，保留搜索和目录'), '', tr('清除筛选'))
  const fields = Object.entries(filterOptions)
  if (showFilter) {
    panel.innerHTML =
      fields
        .map(([k, [label, items]]) => {
          const picked = filter[k] || ''
          if (picked && !Object.hasOwn(items, picked)) Object.assign(items, { [picked]: picked })
          return (
            '<select title="' +
            label +
            '" aria-label="' +
            label +
            '" class="' +
            (picked ? 'active' : '') +
            '" data-filter="' +
            k +
            '">' +
            options({ '': label }, picked) +
            options(items, picked) +
            '</select>'
          )
        })
        .join('') +
      (n ? clear : '') +
      spacer +
      (filter.shelf || filter.topic || filter.vision
        ? ''
        : textBtn('saveSmart', 'FolderPlus', tr('保存为智能文件夹'), 'accent'))
    return
  }
  panel.innerHTML =
    fields
      .filter(([k]) => filter[k])
      .map(([k, [label, items]]) => {
        const value = Object.hasOwn(items, filter[k]) ? items[filter[k]] : filter[k]
        return (
          '<button class="filterChip" data-act="dropFilter" data-key="' +
          k +
          ('" title="' + tr('移除')) +
          label +
          tr('筛选 · ') +
          esc(value) +
          '"><span>' +
          esc(value) +
          '</span>' +
          icon('X', 12) +
          '</button>'
        )
      })
      .join('') +
    spacer +
    (n > 1 ? clear : '') +
    (filter.shelf || filter.topic || filter.vision
      ? ''
      : button('saveSmart', 'FolderPlus', tr('保存为智能文件夹'), 'accent'))
}
function toolbar() {
  panels.fit()
  const isLib = mode === 'library'
  updateViewOptions()
  if (mode === 'player') {
    playerToolbar()
    updateAvailability()
    filterTools()
    bulk()
    return
  }
  let html = !showSide ? button('side', 'PanelLeft', tr('展开素材导航')) + sep : ''
  if (isLib && analysisReturn) html += button('backAnalysis', 'ArrowLeft', tr('返回存储分析  Esc'))
  if (isLib) {
    html +=
      button('grid', 'LayoutGrid', tr('网格视图'), layout === 'grid' ? 'lit' : '') +
      button('list', 'List', tr('列表视图'), layout === 'list' ? 'lit' : '') +
      sep +
      button('add', 'Plus', tr('添加文件夹  ⌘O'), '', tr('添加文件夹')) +
      sep +
      ('<select id="order" title="' + tr('排序') + '">') +
      options(
        filter.shelf || filter.vision
          ? { custom: filter.vision ? tr('相关程度') : tr('自定义顺序'), ...orders }
          : orders,
        filter.order
      ) +
      '</select>' +
      button('sort', filter.asc ? 'ArrowUp' : 'ArrowDown', tr('切换排序方向'))
  } else {
    if (mode === 'duplicates')
      html +=
        '<select id="dupMode" title="' +
        tr('检测方式') +
        '">' +
        options({ exact: tr('完全相同'), visual: tr('画面相似') }, dupMode) +
        '</select>' +
        textBtn(
          'duplicates',
          'ScanSearch',
          (dupMode === 'visual' ? visualChecked : db.checked) ? tr('重新检测') : tr('开始检测'),
          'primary'
        )
    if (mode === 'storage')
      html +=
        '<select id="storageOrder" title="' +
        tr('文件夹排序') +
        '">' +
        options({ bytes: tr('按容量'), count: tr('按数量'), duration: tr('按时长') }, storageOrder) +
        '</select>'
  }
  if (getShelf() && isLib)
    html += button('shelfPlay', 'ListVideo', tr('播放整个分组'), '', '', filter.shelf)
  if (
    filter.shelf ||
    filter.topic ||
    filter.vision ||
    filter.folder ||
    filter.scope !== 'all' ||
    smartId
  )
    html +=
      sep +
      ('<button class="context" data-act="dropScope" title="' + tr('取消范围 · ')) +
      esc(title()) +
      '"><span>' +
      esc(title()) +
      '</span>' +
      icon('X', 13) +
      '</button>'
  $('barStart').innerHTML = html
  for (const el of $('barStart').querySelectorAll('[data-act=grid],[data-act=list]'))
    el.setAttribute('aria-pressed', String(el.dataset.act === layout))
  $('barEnd').innerHTML =
    (isLib
      ? button(
          'visualQuery',
          'ScanSearch',
          tr('本地画面搜索'),
          filter.vision ? 'lit' : '',
          tr('画面搜索')
        )
      : '') +
    button(
      'filter',
      'ListFilter',
      tr('组合筛选'),
      showFilter || customFilters() ? 'lit' : '',
      tr('筛选') + (customFilters() ? ' ' + customFilters() : '')
    ) +
    (!showInfo ? button('info', 'PanelRight', tr('展开检查器  ⌘I')) : '')
  $('barEnd').querySelector('[data-act=filter]').setAttribute('aria-expanded', String(showFilter))
  filterTools()
  bulk()
}
function bulk() {
  $('bulk').hidden = !chosen.size || !['library', 'duplicates'].includes(mode)
  if (!$('bulk').hidden)
    $('bulk').innerHTML =
      '<b>' +
      tr.selection(chosen.size) +
      '</b>' +
      button('selectAll', 'ListChecks', tr('全选')) +
      sep +
      textBtn('playSelected', 'Play', tr('播放')) +
      button('collect', 'FolderHeart', tr('添加到素材集、播放列表或版本组'), '', tr('添加到…')) +
      textBtn('batchTag', 'Tag', tr('标签')) +
      textBtn('rename', 'Pencil', tr('重命名')) +
      textBtn('move', 'FolderInput', tr('移动')) +
      spacer +
      textBtn('trash', 'Trash2', tr('废纸篓'), 'red') +
      sep +
      button('deselect', 'X', tr('取消选择'))
}
function status() {
  const { task: t, count = 0, dirs = 0, done = 0, total = 0 } = visualProgress || task
  if (mode === 'duplicates') {
    for (const b of document.querySelectorAll('[data-act=duplicates]')) {
      b.disabled = !!t || (dupMode === 'visual' && !!remaining)
      const busy = t === 'hash' || t === 'visual'
      const doneBefore = dupMode === 'visual' ? visualChecked : db.checked
      const label = busy ? tr('检测中…') : doneBefore ? tr('重新检测') : tr('开始检测')
      if (b.lastChild?.nodeType === Node.TEXT_NODE) b.lastChild.textContent = label
      b.title = busy ? tr('可从底部状态栏取消检测') : b.disabled ? tr('请等待当前任务完成') : label
      b.setAttribute('aria-label', b.title)
    }
  }
  const statusText = workPaused
    ? tr('任务已暂停')
    : t === 'vision'
      ? tr('本地画面分析 · ') + done + ' / ' + total
      : t === 'proxy'
        ? tr('正在生成本地播放代理 ') + (task.percent || 0) + '%'
        : t === 'visual'
          ? tr('对比画面 ') + done + ' / ' + total
          : t === 'scan'
            ? tr('扫描 ') + dirs + tr.count(dirs, ' 个目录 · ') + count + tr.count(count, ' 条视频')
            : t === 'hash'
              ? tr('核对文件内容 ') + done + ' / ' + total
              : t === 'write'
                ? tr('更新文件 ') + done + ' / ' + total
                : remaining
                  ? tr('正在读取参数 · 剩余 ') + remaining
                  : db.updated
                    ? tr('索引更新于 ') + date(db.updated, true).slice(-5)
                    : tr('等待添加目录')
  const totals = mode === 'duplicates' ? displayedRows : mode === 'player' ? searchedQueue() : filtered
  $('status').classList.toggle('busy', !!(t || remaining))
  $('status').innerHTML =
    icon(t || remaining ? 'LoaderCircle' : 'CircleCheck', 14) +
    '<span>' +
    statusText +
    '</span>' +
    (['scan', 'vision'].includes(t)
      ? button('pauseWork', workPaused ? 'Play' : 'Pause', workPaused ? tr('继续任务') : tr('暂停任务'))
      : '') +
    (t && t !== 'write'
      ? button('cancel', 'X', tr('取消任务'))
      : button('scan', 'RefreshCw', tr('重新扫描  ⌘R'))) +
    (db.errors.length
      ? button(
          'settings',
          'TriangleAlert',
          tr('查看无权限或离线目录'),
          'warning',
          db.errors.length + tr(' 项不可用')
        )
      : '') +
    spacer +
    '<span>' +
    totals.length +
    (tr.count(totals.length, ' 条视频') + '</span>') +
    sep +
    bytes(sum(totals, 'size')) +
    sep +
    '<span>' +
    duration(
      totals.reduce((s, x) => s + (x.meta?.duration || 0), 0),
      true
    ) +
    '</span>' +
    (mode === 'library' && layout === 'grid'
      ? sep +
        icon('ZoomOut', 14) +
        '<input id="zoom" type="range" min="160" max="420" step="5" value="' +
        tile +
        ('" title="' + tr('缩略图大小') + '">') +
        icon('ZoomIn', 14)
      : '')
}
function ratingBadge(x) {
  if (!x.rating) return ''
  return (
    '<span class="score" title="' +
    x.rating +
    (tr.count(x.rating, ' 星') + '">') +
    icon('Star', 11) +
    x.rating +
    '</span>'
  )
}
function thumb(x, showBadges = false) {
  return (
    '<div class="thumb" draggable="true" data-thumb="' +
    x.id +
    '">' +
    icon(x.offline ? 'CloudOff' : x.meta?.invalid ? 'FileWarning' : 'Film', 26) +
    '<img hidden alt="" draggable="false">' +
    (x.offline
      ? '<span class="offline">' + icon('CloudOff', 13) + (tr(' 离线') + '</span>')
      : x.meta?.invalid
        ? '<span class="offline">' + tr('待检查') + '</span>'
        : '') +
    '<time>' +
    duration(x.meta?.duration) +
    '</time>' +
    (showBadges ? ratingBadge(x) : '') +
    (x.position > 0 && x.meta?.duration
      ? '<em style="width:' + Math.min(100, (x.position / x.meta.duration) * 100) + '%"></em>'
      : '') +
    '</div>'
  )
}
function stopVideo(v) {
  if (v) {
    v.ontimeupdate = v.onloadeddata = v.onseeked = v.onloadedmetadata = v.onerror = null
    v.pause()
    v.removeAttribute('src')
    v.load()
    v.remove()
  }
}
async function still(x) {
  let image = await call('thumb', x.id)
  if (x.stamp !== byId.get(x.id)?.stamp) return null
  if (image || x.offline || x.meta?.invalid) return image
  const v = document.createElement('video')
  v.crossOrigin = 'anonymous'
  v.muted = true
  v.preload = 'auto'
  try {
    image = await new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(null), 6000)
      const done = (p) => {
        clearTimeout(timeout)
        resolve(p)
      }
      v.onerror = () => done(null)
      v.onloadedmetadata = () => {
        v.currentTime = Math.max(0, Math.min(20, v.duration * 0.18) || 0)
      }
      v.onseeked = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = Math.min(480, v.videoWidth)
          canvas.height = Math.max(1, Math.round((canvas.width * v.videoHeight) / v.videoWidth))
          canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height)
          done(canvas.toDataURL('image/jpeg', 0.83))
        } catch {
          done(null)
        }
      }
      v.src = mediaURL(x)
    })
    if (image) call('cache', { id: x.id, stamp: x.stamp, image }).catch(() => {})
    return image
  } finally {
    stopVideo(v)
  }
}
const thumbKey = (x) => (x?.poster == null ? x?.stamp : x.stamp + '|' + x.poster)
function pump() {
  while (thumbBusy < 3 && thumbQueue.length) {
    const el = thumbQueue.shift()
    if (!el.isConnected) continue
    const id = el.dataset.thumb,
      x = byId.get(id)
    if (!x) continue
    const waitingKey = thumbKey(x)
    if (thumbWait.has(waitingKey)) {
      thumbWait.get(waitingKey).push(el)
      continue
    }
    thumbWait.set(waitingKey, [el])
    thumbBusy++
    ;(thumbs.has(waitingKey) ? Promise.resolve(thumbs.get(waitingKey)) : still(x))
      .catch(() => null)
      .then((image) => {
        if (image) {
          if (thumbs.size > 350) thumbs.delete(thumbs.keys().next().value)
          thumbs.set(waitingKey, image)
          for (const el of thumbWait.get(waitingKey))
            if (el.isConnected && thumbKey(byId.get(el.dataset.thumb)) === waitingKey) {
              const img = el.querySelector('img')
              img.src = image
              img.hidden = false
            }
        }
        thumbWait.delete(waitingKey)
        thumbBusy--
        pump()
      })
  }
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries)
      if (isIntersecting) {
        observer.unobserve(target)
        thumbQueue.push(target)
      }
    pump()
  },
  { rootMargin: '200px' }
)
function releaseThumbs(root) {
  for (const el of root.querySelectorAll('[data-thumb]')) observer.unobserve(el)
}
function watchThumbs(root) {
  for (const el of root.querySelectorAll('[data-thumb]')) {
    const image = thumbs.get(thumbKey(byId.get(el.dataset.thumb)))
    if (image) {
      const img = el.querySelector('img')
      img.src = image
      img.hidden = false
    } else observer.observe(el)
  }
}
function stopHover() {
  clearTimeout(hoverTimer)
  if (hoverVideo?.parentNode) {
    hoverVideo.parentNode.classList.remove('preview')
    hoverVideo.parentNode.querySelector('time').textContent = duration(byId.get(hoverId)?.meta?.duration)
  }
  stopVideo(hoverVideo)
  hoverVideo = null
  hoverId = ''
}
function hover(event) {
  const el = event.target.closest('.card .thumb,.listrow .thumb')
  const id = el?.dataset.thumb
  if (!id || byId.get(id)?.offline || byId.get(id)?.meta?.invalid) {
    stopHover()
    return
  }
  const r = el.getBoundingClientRect(),
    pos = Math.max(0, Math.min(0.999, (event.clientX - r.x) / r.width))
  if (hoverId === id) {
    // Track the actual pointer position. Tiny touchpad movements should not pause a preview.
    if (
      hoverVideo &&
      Number.isFinite(hoverVideo.duration) &&
      Math.abs(event.clientX - hoverX) >= (hoverVideo.paused ? 1 : 3)
    ) {
      hoverX = event.clientX
      hoverVideo.pause()
      hoverVideo.currentTime = pos * hoverVideo.duration
      el.style.setProperty('--head', pos * 100 + '%')
    }
    return
  }
  stopHover()
  hoverId = id
  hoverX = event.clientX
  hoverTimer = setTimeout(() => {
    if (!el.isConnected || document.body.classList.contains('resizing')) return
    const v = (hoverVideo = document.createElement('video'))
    v.muted = true
    v.loop = true
    v.src = mediaURL(byId.get(id))
    v.playsInline = true
    v.onloadeddata = () => {
      if (v !== hoverVideo) return
      v.requestVideoFrameCallback(() => {
        if (v === hoverVideo) el.classList.add('preview')
      })
      v.play().catch(() => {})
    }
    v.ontimeupdate = () => {
      el.style.setProperty('--head', (v.currentTime / v.duration) * 100 + '%')
      el.querySelector('time').textContent = duration(v.currentTime)
    }
    el.append(v)
  }, 380)
}
function card(x, list = false) {
  const m = x.meta || {},
    on = chosen.has(x.id),
    sub =
      !showSpecs && !showSize
        ? ''
        : x.offline
          ? tr('离线')
          : m.invalid
            ? tr('无法读取')
            : [
                showSpecs && m.width ? resolution(x) + (m.fps ? ' · ' + m.fps + ' fps' : '') : '',
                showSize ? bytes(x.size) : ''
              ]
                .filter(Boolean)
                .join(' · ')
  return (
    '<article draggable="true" tabindex="0" aria-label="' +
    esc(x.name) +
    '" data-id="' +
    x.id +
    '" class="' +
    (list ? 'listrow' : 'card') +
    (active === x.id ? ' selected' : '') +
    (on ? ' checked' : '') +
    '">' +
    thumb(x, !list) +
    (!list ? stackBadge(x.id) : '') +
    button('choose', on ? 'SquareCheck' : 'Square', tr('多选'), 'choose', '', x.id) +
    '<div class="identity">' +
    button(
      'play',
      'CirclePlay',
      x.last ? tr('已看 · 播放') : tr('未看 · 播放'),
      x.last ? 'clipPlay seen' : 'clipPlay',
      '',
      x.id
    ) +
    (list ? ratingBadge(x) : '') +
    '<b title="' +
    esc(x.path) +
    '">' +
    clipName(x.name) +
    '</b>' +
    (list
      ? folderPath(x.folder)
      : sub
        ? '<small title="' + esc(sub) + '">' + esc(sub) + '</small>'
        : '') +
    '</div>' +
    (list
      ? '<span>' +
        x.ext +
        '</span><span>' +
        esc(resolution(x)) +
        '</span><span>' +
        bytes(x.size) +
        '</span><span>' +
        date(x.mtime) +
        '</span>'
      : '<span class="format">' + x.ext + '</span>') +
    button(
      'fav',
      'Heart',
      x.fav ? tr('取消收藏') : tr('收藏'),
      x.fav ? 'favorite marked' : 'favorite',
      '',
      x.id
    ) +
    '</article>'
  )
}
const detailTabs = tr.group({ Info: '素材信息', Film: '视频参数', Folder: '文件位置' })
function detailHeading() {
  const tabs = Object.entries(detailTabs)
    .map(([key, label]) =>
      button('detailTab', key, label, key === detailTab ? 'chosenTab' : '', '', key)
    )
    .join('')
  return `<div class="paneHead">
    ${button('info', 'PanelRightClose', tr('收起素材信息  ⌘I'))}
    <div class="paneTabs">${tabs}</div>
    ${button('scan', 'RefreshCw', tr('重新扫描  ⌘R'))}
    <div class="paneTitle">${detailTabs[detailTab]}</div>
  </div><div class="inspect" data-tab="${detailTab}">`
}
function inspector() {
  const el = $('inspector')
  el.hidden = !showInfo
  if (!showInfo) return
  if (mode === 'storage') return volumeInspector(el)
  if (['library', 'duplicates'].includes(mode) && chosen.size >= 2) return batchInspector(el)
  releaseThumbs(el)
  const x = mode === 'player' ? current() : selected(),
    key = x ? mode + ':' + x.id : '',
    scroll = el.dataset.id === key ? el.scrollTop : 0
  el.dataset.id = key || ''
  if (!x && mode === 'duplicates')
    return summaryInspector(
      el,
      tr('检测范围'),
      '<div class="subhead">' +
        tr('全部在线素材') +
        '</div><div class="volume"><b>' +
        db.items.filter((y) => !y.offline).length +
        (tr.count(db.items.filter((y) => !y.offline).length, ' 条视频') +
          '</b><p>' +
          tr('检测只读取文件。左侧目录和搜索框可缩小结果展示范围。') +
          '</p></div><div class="subhead">' +
          tr('检测方式') +
          '</div><p>' +
          tr('完全相同') +
          '</p><small>' +
          tr('逐字节读取并核对完整文件摘要。') +
          '</small><p>' +
          tr('画面相似') +
          '</p><small>' +
          tr('按时长和画面找出可能的其他版本。') +
          '</small>')
    )
  if (!x && !db.roots.length && !db.files.length)
    return summaryInspector(
      el,
      tr('检查器'),
      '<div class="volume"><div class="line">' +
        icon('HardDrive', 17) +
        ('<b>' +
          tr('本地资料库') +
          '</b></div><p>' +
          tr('视频留在原位置。缩略图、标签和播放记录存放在这台 Mac 上。') +
          '</p></div>') +
        ('<div class="subhead">' + tr('开始浏览') + '</div>') +
        [
          ['openFiles', 'FileVideo', tr('打开视频'), tr('仅添加所选文件，按选择顺序播放。')],
          ['add', 'FolderPlus', tr('添加文件夹'), tr('包含子文件夹，可随时重新扫描。')],
          ['common', 'FolderSearch', tr('扫描常用目录'), tr('检查桌面、文稿、下载和影片。')]
        ]
          .map(
            ([act, i, name, desc]) =>
              '<button class="startAction" data-act="' +
              act +
              '">' +
              icon(i, 15) +
              '<span>' +
              name +
              '<small>' +
              desc +
              '</small></span>' +
              icon('ChevronRight', 12) +
              '</button>'
          )
          .join('') +
        ('<div class="subhead">' +
          tr('浏览快捷键') +
          '</div><div class="short">' +
          tr('播放所选视频') +
          '<kbd>' +
          tr('空格') +
          '</kbd></div><div class="short">' +
          tr('连续选择') +
          '<kbd>' +
          tr('⇧ 点击') +
          '</kbd></div><div class="short">' +
          tr('搜索素材') +
          '<kbd>⌘ F</kbd></div>')
    )
  if (!x)
    return summaryInspector(
      el,
      tr('检查器'),
      '<div class="emptyInspector">' +
        icon('MousePointerClick', 32) +
        ('<p>' + tr('当前范围没有可查看的素材') + '</p></div>')
    )
  const m = x.meta || {}
  const fields = (arr) =>
    '<dl>' + arr.map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v || '—') + '</dd>').join('') + '</dl>'
  let html = detailHeading()
  html +=
    '<div class="line"><h2 title="' +
    esc(x.name) +
    '">' +
    esc(x.name) +
    '</h2>' +
    spacer +
    button('fav', 'Heart', x.fav ? tr('取消收藏') : tr('收藏'), x.fav ? 'marked' : '', '', x.id) +
    '</div>' +
    (mode === 'player'
      ? nowPlaying(x)
      : '<button class="nowPlaying" data-act="play" data-key="' +
        x.id +
        '">' +
        thumb(x) +
        '<span>' +
        icon('CirclePlay', 14) +
        (x.position ? tr('继续播放') : tr('播放')) +
        '</span></button>') +
    '<div class="stars">' +
    [1, 2, 3, 4, 5]
      .map((n) => button('rate', 'Star', n + tr.count(n, ' 星'), x.rating >= n ? 'rated' : '', '', n))
      .join('') +
    spacer +
    (x.offline
      ? '<small>' + tr('已离线') + '</small>'
      : button('reveal', 'FolderOpen', tr('在 Finder 中显示')) +
        button('external', 'ExternalLink', tr('使用默认播放器打开'))) +
    '</div>' +
    ('<h3>' + tr('标签') + '</h3><div class="chips">') +
    x.tags
      .map(
        (t) =>
          '<button data-act="removeTag" data-key="' +
          esc(t) +
          ('" title="' + tr('移除标签') + '">') +
          esc(t) +
          icon('X', 12) +
          '</button>'
      )
      .join('') +
    textBtn('addTag', 'Plus', tr('添加标签'), 'addTag') +
    '</div>' +
    ('<div class="videoFields"><h3>' + tr('视频信息') + '</h3>') +
    (m.invalid
      ? '<div class="volume"><p>' +
        tr('无法读取 ') +
        esc(x.ext) +
        (tr(' 视频参数。请确认文件已完整拷贝。') + '</p></div>')
      : fields([
          [tr('格式'), x.ext + (m.codec ? ' / ' + m.codec : '')],
          [tr('分辨率'), resolution(x)],
          [tr('帧率'), m.fps ? m.fps + ' fps' + (m.vfr ? ' · VFR' : '') : ''],
          [tr('时长'), duration(m.duration, true)],
          [tr('总帧数'), m.frames],
          [tr('码率'), m.bitrate ? (m.bitrate / 1e6).toFixed(2) + ' Mbps' : ''],
          [tr('色彩'), [m.color, m.depth ? m.depth + ' bit' : ''].filter(Boolean).join(' · ')],
          [tr('音频'), m.audio]
        ])) +
    ('</div><div class="fileFields"><h3>' + tr('文件信息') + '</h3>') +
    fields([
      [tr('大小'), bytes(x.size)],
      [tr('创建日期'), date(x.birth, true)],
      [tr('修改日期'), date(x.mtime, true)],
      [tr('上次播放'), date(x.last, true)]
    ]) +
    '<div class="location">' +
    esc(x.path) +
    '</div>' +
    (x.offline
      ? '<p class="hint">' + tr('重新连接磁盘并扫描后可整理原文件。') + '</p>'
      : '<div class="line actions">' +
        textBtn('rename', 'Pencil', tr('改名')) +
        textBtn('move', 'FolderInput', tr('移动')) +
        button('trash', 'Trash2', tr('移到废纸篓'), 'red') +
        '</div>') +
    '</div></div>'
  el.innerHTML = html
  for (const tab of el.querySelectorAll('[data-act=detailTab]'))
    tab.setAttribute('aria-pressed', String(tab.dataset.key === detailTab))
  inspectorExtras(el, x)
  if (mode === 'player') updatePlayingLabel()
  el.scrollTop = scroll
  watchThumbs(el)
}
function empty(i, title, desc, actions = '') {
  return (
    '<div class="empty"><div class="graphic">' +
    icon(i, 39) +
    '</div><h2>' +
    esc(title) +
    '</h2><p>' +
    esc(desc) +
    '</p><div class="line">' +
    actions +
    '</div></div>'
  )
}
const gridGap = 20
function virtual(force = false) {
  if (mode === 'storage' || mode === 'duplicates') return drawReport()
  const el = $('content'),
    area = $('virtual')
  if (!area || mode !== 'library') return
  const list = layout === 'list',
    gap = gridGap,
    caption = showSpecs || showSize ? 48 : 32,
    w = area.clientWidth
  columns = list ? 1 : Math.max(1, Math.floor((w + gap) / (tile + gap)))
  const width = (w - (columns - 1) * gap) / columns
  const step = list ? 65 : Math.floor(((width - 2) * 9) / 16) + caption + 2 + gap
  if (!list) area.style.setProperty('--caption', caption + 'px')
  const first = Math.max(0, Math.floor(el.scrollTop / step) - 2) * columns
  const end = Math.min(filtered.length, first + columns * (Math.ceil(el.clientHeight / step) + 6))
  const key = [first, end, columns, step, layout].join('-')
  if (!force && key === virtualKey) return
  virtualKey = key
  stopHover()
  area.style.height = Math.ceil(filtered.length / columns) * step + 'px'
  releaseThumbs(area)
  area.innerHTML =
    '<div class="tiles" style="top:' +
    Math.floor(first / columns) * step +
    'px;grid-template-columns:repeat(' +
    columns +
    ',minmax(0,1fr));grid-auto-rows:' +
    (list ? step : step - gap) +
    'px">' +
    filtered
      .slice(first, end)
      .map((x) => card(x, list))
      .join('') +
    '</div>'
  watchThumbs(area)
}
function storage() {
  const rows = Queries.storageRows(filtered, filter, recursive, storageOrder)
  const total = sum(filtered, 'size'),
    max = rows.reduce((n, row) => Math.max(n, row.bytes), 1)
  const groups = {}
  for (const x of filtered) groups[x.ext] = (groups[x.ext] || 0) + x.size
  const types = Object.entries(groups).sort((a, b) => b[1] - a[1])
  const colors = ['#64abd2', '#79bcae', '#ac9ac9', '#dcb374', '#89b5ed', '#de92a3']
  const allDuration = filtered.reduce((n, x) => n + (x.meta?.duration || 0), 0)
  return (
    '<div class="analysis"><div class="summary">' +
    summaryMetrics([
      [tr('视频容量'), bytes(total)],
      [tr('视频数量'), filtered.length],
      [tr('总时长'), duration(allDuration, true)]
    ]) +
    '<div class="meter">' +
    types
      .map(
        ([k, s], i) =>
          '<i title="' +
          k +
          ' · ' +
          bytes(s) +
          '" style="background:' +
          colors[i % 6] +
          ';width:' +
          (s / (total || 1)) * 100 +
          '%"></i>'
      )
      .join('') +
    '</div><div class="legend">' +
    types
      .map(
        ([k, s], i) =>
          '<button data-act="ext" data-key="' +
          k +
          '"><i style="background:' +
          colors[i % 6] +
          '"></i>' +
          k +
          ' <small>' +
          bytes(s) +
          '</small></button>'
      )
      .join('') +
    '</div>' +
    '</div>' +
    ('<div class="line"><strong>' + tr('文件夹分布') + '</strong>') +
    spacer +
    button(
      'recursive',
      recursive ? 'SquareCheck' : 'Square',
      tr('子目录容量也会计入上级目录'),
      '',
      tr('包含子目录')
    ) +
    '</div>' +
    ('<div class="storagehead"><span>' +
      tr('文件夹') +
      '</span><span>' +
      tr('视频数') +
      '</span><span>' +
      tr('时长') +
      '</span><span>' +
      tr('容量') +
      '</span></div>') +
    folderRows(
      rows,
      (n) =>
        '<button class="srow" data-act="openFolder" data-key="' +
        esc(n.p) +
        '"><span title="' +
        esc(n.p) +
        '">' +
        icon('Folder') +
        '<b>' +
        esc(n.name) +
        '</b>' +
        folderPath(n.p) +
        '<i style="width:' +
        Math.min(100, (n.bytes / (recursive ? total || 1 : max)) * 100) +
        '%"></i></span><span>' +
        n.count +
        '</span><span>' +
        duration(n.duration, true) +
        '</span><span>' +
        bytes(n.bytes) +
        '</span></button>'
    ) +
    '</div>'
  )
}
function duplicateView() {
  const visual = dupMode === 'visual',
    groups = displayedGroups
  if (!groups.length) {
    const checked = visual ? visualChecked : db.checked
    const available = (visual ? visualGroups : db.groups).length
    const count = db.items.filter((x) => !x.offline).length
    const skipped = visual ? visualSkipped : db.hashErrors
    const why = visual
      ? tr('按时长和四帧画面查找相似版本，忽略音轨。请手动核对差异。')
      : tr('核对文件的完整内容。检测只读，原文件会保留。')
    const filteredOut = checked && available
    const retry =
      count >= 2
        ? textBtn(
            'duplicates',
            'ScanSearch',
            checked ? tr('重新检测') : tr('开始检测'),
            filteredOut ? 'solid' : 'primary'
          )
        : textBtn('add', 'FolderPlus', tr('添加文件夹'), 'primary')
    return empty(
      visual ? 'ScanSearch' : 'Copy',
      filteredOut
        ? tr('当前范围没有匹配组')
        : checked
          ? visual
            ? tr('未发现相似视频')
            : tr('未发现完全相同的视频')
          : visual
            ? tr('查找画面相似的视频')
            : tr('查找完全相同的视频'),
      filteredOut
        ? tr('资料库中另有 ') + available + tr(' 组结果，可清除条件查看。')
        : (count < 2 ? tr('至少需要两条在线素材。') : tr('检测全部 ') + count + tr(' 条在线素材。')) +
            why +
            (skipped ? tr(' 上次跳过 ') + skipped + tr(' 条。') : ''),
      (filteredOut ? textBtn('scope', 'List', tr('查看全部结果'), 'primary', 'all') : '') + retry
    )
  }
  const extra = groups.reduce((s, g) => s + (g.length - 1) * g[0].size, 0)
  return (
    '<div class="analysis"><div class="summary">' +
    summaryMetrics([
      [tr('匹配组'), groups.length],
      [tr('涉及视频'), displayedRows.length],
      visual ? [tr('无法抽帧'), visualSkipped] : [tr('额外副本容量'), bytes(extra)]
    ]) +
    (visual
      ? '<p>' + tr('已抽取四帧进行画面对比。请人工核实版本、声音和剪辑差异。') + '</p>'
      : '<p>' +
        tr('按整组展示匹配项。硬链接与磁盘克隆的实际可释放空间可能更小。') +
        (!db.checked ? tr('素材库已更新，请重新检测。') : '') +
        '</p>') +
    '</div>' +
    duplicateRows(groups, visual) +
    '</div>'
  )
}
function noMatches() {
  const group = getShelf()
  const scene = filter.vision || filter.topic
  const query = filter.q.trim()
  const filters = customFilters()
  const all = textBtn('scope', 'Library', tr('所有视频'), 'solid', 'all')
  if (query || filters) {
    const place = filter.folder || group || scene || filter.scope !== 'all'
    const where = place ? tr('「') + title() + tr('」中') : ''
    return empty(
      'FolderSearch',
      tr('没有匹配的视频'),
      where +
        (query ? tr('未找到与“') + query + tr('”匹配的视频。') : tr('没有视频符合当前筛选。')) +
        (filters && query ? tr('当前还应用了 ') + filters + tr(' 个筛选条件。') : ''),
      (query ? textBtn('clearSearch', 'X', tr('清除搜索'), 'primary') : '') +
        (filters ? textBtn('reset', 'ListFilter', tr('清除筛选'), query ? 'solid' : 'primary') : '') +
        (place && query ? textBtn('searchAll', 'Library', tr('在所有视频中搜索'), 'solid') : '')
    )
  }
  if (group && !group.ids.length)
    return empty(
      shelfIcons[group.kind],
      tr('「') + group.name + tr('」中暂无视频'),
      tr('在素材库拖动文件名至左侧分组，或选中视频后右键添加。'),
      all
    )
  if (scene)
    return empty(
      'ScanSearch',
      tr('没有匹配的画面'),
      tr('试试较短的关键词，或为更多目录建立本地画面索引。'),
      textBtn('visualQuery', 'Search', tr('重新搜索'), 'primary') +
        textBtn('visionPrefs', 'Settings', tr('管理画面索引'), 'solid') +
        all
    )
  const copy = {
    fav: ['Heart', tr('还没有收藏'), tr('点击视频上的心形按钮，之后可以在这里快速找到它。')],
    resume: ['CirclePlay', tr('没有未播完的视频'), tr('保留播放进度的视频会显示在这里。')],
    history: ['History', tr('暂无播放历史'), tr('播放过的视频会按观看时间显示在这里。')],
    recent: ['Clock3', tr('近七天没有新增视频'), tr('可以添加文件夹，或从 Finder 拖入视频。')]
  }
  if (copy[filter.scope] && !filter.folder) return empty(...copy[filter.scope], all)
  return empty(
    'FolderSearch',
    tr('当前目录没有视频'),
    tr('请确认文件位置和读取权限，或重新扫描。'),
    textBtn('scan', 'RefreshCw', tr('重新扫描'), 'primary') +
      textBtn('preferences', 'Settings', tr('磁盘与设备'), 'solid') +
      all
  )
}
function content(reset = false) {
  stopHover()
  const el = $('content'),
    top = reset ? 0 : el.scrollTop
  $('stage').hidden = mode !== 'player' || !current()
  el.hidden = !$('stage').hidden
  if (el.hidden) return
  releaseThumbs(el)
  reportWindow = null
  el.className = layout === 'list' ? 'list' : ''
  if (!db.items.length && task.task === 'scan') {
    el.innerHTML = empty(
      'LoaderCircle',
      tr('正在扫描视频'),
      '',
      textBtn('cancel', 'X', tr('取消扫描'), 'solid')
    )
    el.querySelector('.empty').classList.add('scanning')
    scanProgress()
  } else if (
    !filtered.length &&
    (filter.q.trim() ||
      customFilters() ||
      filter.shelf ||
      filter.vision ||
      filter.topic ||
      filter.folder ||
      filter.scope !== 'all')
  ) {
    el.innerHTML = noMatches()
  } else if (!db.roots.length && !db.files.length)
    el.innerHTML =
      empty(
        'FolderPlus',
        tr('添加本地视频'),
        tr('拖入文件夹建立索引，或拖入视频直接播放。原文件保留在原处。'),
        textBtn('add', 'FolderPlus', tr('选择文件夹'), 'primary') +
          textBtn('openFiles', 'FileVideo', tr('打开视频'), 'solid') +
          textBtn('common', 'FolderSearch', tr('扫描常用目录'), 'solid')
      ) +
      ('<div class="onboarding">' +
        tr('常用目录包括桌面、文稿、下载和影片') +
        '<br><button data-act="home">' +
        tr('扫描整个个人目录') +
        '</button></div>')
  else if (!filtered.length) el.innerHTML = noMatches()
  else if (mode === 'duplicates') el.innerHTML = duplicateView()
  else if (mode === 'storage') el.innerHTML = storage()
  else if (mode === 'player')
    el.innerHTML = empty(
      'MonitorPlay',
      tr('选择素材开始播放'),
      tr('从左侧播放列表选择一条视频。'),
      textBtn('back', 'Library', tr('返回素材库'), 'solid')
    )
  else {
    el.innerHTML = (layout === 'list' ? listHeader() : '') + '<div id="virtual"></div>'
    $('virtual').style.setProperty('--grid-gap', gridGap + 'px')
    virtual(true)
  }
  el.scrollTop = top
  if ($('virtual') || $('reportArea')) virtual()
  else watchThumbs(el)
}
function scanProgress() {
  const label = $('content').querySelector('.scanning p')
  if (label)
    label.textContent =
      tr('已检查 ') +
      (task.dirs || 0) +
      tr.count(task.dirs || 0, ' 个目录，找到 ') +
      (task.count || 0) +
      tr.count(task.count || 0, ' 条本地视频。')
}
function render(reset = false, follow = false) {
  observer.disconnect()
  recalc()
  header()
  sidebar(follow)
  toolbar()
  inspector()
  content(reset)
  status()
}
function selectActive(id, multi = false, range = false) {
  if (!selectionOrder().some((x) => x.id === id)) return
  if (range && (anchor || active)) {
    anchor ||= active
    chosen = new Set(Selection.range(selectionOrder(), anchor, id))
  } else {
    if (multi) {
      if (!chosen.size && multi === 'cmd' && active && active !== id) chosen.add(active)
      chosen.has(id) ? chosen.delete(id) : chosen.add(id)
    } else chosen.clear()
    anchor = id
  }
  active = chosen.size && !chosen.has(id) ? [...chosen].at(-1) : id
  for (const el of document.querySelectorAll('article[data-id]')) {
    el.classList.toggle('selected', el.dataset.id === active)
    const on = chosen.has(el.dataset.id)
    el.classList.toggle('checked', on)
    el.querySelector('.choose').innerHTML = icon(on ? 'SquareCheck' : 'Square')
  }
  inspector()
  bulk()
  status()
}

let dupMode = 'exact',
  visualGroups = [],
  visualChecked = false,
  visualSkipped = 0,
  visualController,
  visualProgress
async function checkVisual() {
  if (task.task || visualController) throw Error(tr('请等待当前任务完成'))
  if (remaining) throw Error(tr('请等视频参数读取完成再检测相似画面'))
  const ctl = (visualController = new AbortController()),
    samples = []
  const candidates = Similarity.shortlist(db.items)
  let skipped = 0,
    lastPaint = 0
  try {
    for (const x of candidates) {
      visualProgress = { task: 'visual', done: samples.length + skipped, total: candidates.length }
      if (Date.now() - lastPaint > 120) {
        status()
        lastPaint = Date.now()
      }
      try {
        samples.push({ x, frames: await Similarity.sample(x, ctl.signal) })
      } catch {
        skipped++
      }
      if (ctl.signal.aborted) return
    }
    visualGroups = Similarity.group(samples)
    visualSkipped = skipped
    visualChecked = true
    toast(
      tr('发现 ') + visualGroups.length + tr(' 组相似画面，跳过 ') + skipped + tr.count(skipped, ' 条')
    )
    if (mode === 'duplicates') {
      render(true)
    }
  } finally {
    visualController = null
    visualProgress = null
    status()
  }
}
