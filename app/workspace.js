'use strict'
// The library order and the order of rows in a duplicate group need not agree.
// Use the same ordered IDs for drawing, Shift selection, preview and playback.
const Selection = (() => {
  function groups(records, matches, byId, visual) {
    const ids = new Set(matches.map((x) => x.id))
    return records
      .filter((g) => g.some((id) => ids.has(id)))
      .map((g) => g.map((id) => byId.get(id)).filter(Boolean))
      .filter((g) => g.length > 1)
      .sort((a, b) =>
        visual ? b.length - a.length : b[0].size * (b.length - 1) - a[0].size * (a.length - 1)
      )
  }
  function range(rows, start, end) {
    const a = rows.findIndex((x) => x.id === start),
      b = rows.findIndex((x) => x.id === end)
    if (b < 0) return []
    if (a < 0) return [end]
    return rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id)
  }
  function visible(rows, selection) {
    const allowed = new Set(rows.map((x) => x.id))
    return new Set([...selection].filter((id) => allowed.has(id)))
  }
  return { groups, range, visible }
})()
if (typeof module !== 'undefined') module.exports = Selection
let displayedGroups = [],
  displayedRows = [],
  queueSearch = ''
const memory = new Map()
let analysisReturn = null,
  openingDetail = false
function openDetail(patch) {
  saveView()
  analysisReturn = { filter: { ...filter }, smartId, showFilter }
  mode = 'library'
  active = ''
  chosen.clear()
  openingDetail = true
  try {
    changeFilter(patch)
  } finally {
    openingDetail = false
  }
}
function returnToAnalysis() {
  if (!analysisReturn) return
  const prior = analysisReturn
  filter = prior.filter
  if (filter.folder && !folderIndex.nodes.has(filter.folder)) {
    filter.folder = ''
    filter.direct = false
  }
  smartId = prior.smartId
  showFilter = prior.showFilter
  restoreView('storage')
  analysisReturn = null
}
function selectionOrder() {
  if (mode === 'duplicates') return displayedRows
  if (mode === 'library') return filtered
  return []
}
function saveView() {
  if (mode === 'player') return
  const view = {
    top: $('content').scrollTop,
    side: $('side').scrollTop,
    inspector: $('inspector').scrollTop,
    focus: active,
    anchor,
    chosen: [...chosen].map((id) => [id, byId.get(id)?.stamp]),
    context: JSON.stringify(filter),
    kind: dupMode
  }
  if (mode === 'library' && analysisReturn) analysisReturn.detail = view
  else memory.set(mode, view)
}
function restoreView(destination, fromPlayer = false) {
  const state =
    destination === 'library' && analysisReturn ? analysisReturn.detail : memory.get(destination)
  const same =
    state?.context === JSON.stringify(filter) && (destination !== 'duplicates' || state.kind === dupMode)
  const playedId = playerId,
    previous = returnMode
  if (mode === 'player') leavePlayer()
  else saveView()
  mode = destination
  const unchanged = same && state.chosen.every(([id, stamp]) => byId.get(id)?.stamp === stamp)
  chosen = new Set(unchanged ? state.chosen.map(([id]) => id) : [])
  anchor = unchanged ? state.anchor : ''
  active = same ? state.focus : ''
  if (fromPlayer && previous === mode && playedId && !chosen.size) active = playedId
  render(true)
  $('side').scrollTop = state?.side || 0
  if (same && state.focus === active) $('inspector').scrollTop = state.inspector
  $('content').scrollTop = same ? state.top : 0
  virtual()
  if (fromPlayer && state?.focus !== active) revealFocus()
}
function revealFocus() {
  if (!active) return
  const content = $('content')
  if (mode === 'library') {
    const area = $('virtual')
    if (!area) return
    const i = filtered.findIndex((x) => x.id === active)
    const row = area.firstElementChild
    if (i < 0 || !row) return
    const list = layout === 'list'
    const step = parseFloat(row.style.gridAutoRows) + (list ? 0 : gridGap)
    const start = Math.floor(i / columns) * step
    if (
      start < content.scrollTop ||
      start + step + (list ? 32 : gridGap) > content.scrollTop + content.clientHeight
    ) {
      content.scrollTop = Math.max(
        0,
        start + step / 2 - content.clientHeight / 2 + (list ? 32 : gridGap)
      )
      virtual()
    }
  } else if (mode === 'duplicates') {
    revealReportRow(active)
  }
}
let searchOrigin
function searchInput(value) {
  if (mode === 'player') {
    queueSearch = value
    if (!showSide) {
      showSide = true
      toolbar()
    }
    $('side').scrollTop = 0
    sidebar(true)
    controls()
    status()
    updateSearch()
    return
  }
  if (filter.q === value) return
  // Typing doesn't change the tree or tag counts. Keep these nodes and the keyboard focus.
  if (smartId) return changeFilter({ q: value })
  if (!filter.q && value) {
    searchOrigin = { mode, layout, active, top: $('content').scrollTop, filter }
  }
  if (searchOrigin?.filter !== filter || searchOrigin.mode !== mode) searchOrigin = null
  filter = { ...filter, q: value }
  if (searchOrigin) searchOrigin.filter = filter
  chosen.clear()
  anchor = ''
  active = value ? '' : searchOrigin?.active || ''
  recalc()
  updateSearch()
  workspaceCaption()
  bulk()
  content(true)
  inspector()
  status()
  if (!value && searchOrigin) {
    if (layout === searchOrigin.layout) {
      $('content').scrollTop = searchOrigin.top
      virtual()
    } else revealFocus()
    searchOrigin = null
  }
}
function updateSearch() {
  const q = $('q'),
    value = mode === 'player' ? queueSearch : filter.q
  if (q.value !== value) q.value = value
  q.placeholder = mode === 'player' ? tr('筛选播放列表') : tr('名称、路径、标签、编码')
  q.setAttribute('aria-label', q.placeholder)
  $('clearSearch').hidden = !value
  q.parentElement.querySelector('kbd').hidden = !!value
}
function confirmRemoval(kind, key) {
  const smart = kind === 'dropSmart'
  const scope = smart ? db.smart.find((s) => s.id === key)?.name : key
  const n = smart ? 0 : db.items.filter((x) => Queries.inFolder(x.path, key)).length
  modal(
    smart
      ? tr('移除智能文件夹？')
      : db.files.includes(key)
        ? tr('从索引中移除视频？')
        : tr('移除扫描位置？'),
    '<div class="location">' +
      esc(scope) +
      '</div><p class="hint">' +
      (smart
        ? tr('只移除这条筛选规则。视频、标签和播放记录将保留。')
        : tr('将从索引移除 ') +
          n +
          tr.count(n, ' 条视频及其标签、评分和播放记录。磁盘上的原文件会保留。')) +
      '</p>',
    textBtn(smart ? 'close' : 'settings', '', tr('取消'), 'solid') +
      textBtn('confirmRemove', 'FolderMinus', tr('确认移除'), 'danger', key)
  )
  $('modal').dataset.removing = kind
}
function summaryInspector(el, title, body) {
  const scroll = el.dataset.id === title ? el.scrollTop : 0
  el.dataset.id = title
  releaseThumbs(el)
  el.innerHTML =
    '<div class="paneHead summaryHead">' +
    button('info', 'PanelRightClose', tr('收起检查器  ⌘I')) +
    '<div class="paneTitle">' +
    esc(title) +
    '</div>' +
    button('scan', 'RefreshCw', tr('重新扫描  ⌘R')) +
    '</div><div class="inspect summaryInspect">' +
    body +
    '</div>'
  el.scrollTop = scroll
  if (mode === 'player') updateAvailability()
  watchThumbs(el)
}
function mediaRow(x, removable = false) {
  const subtitle = removable ? base(x.folder) + ' · ' + bytes(x.size) : bytes(x.size) + ' · ' + x.ext
  return (
    '<div class="miniRow"><button class="miniMedia" data-act="play" data-key="' +
    x.id +
    '" title="' +
    esc(x.path) +
    '">' +
    thumb(x) +
    '<span><b>' +
    clipName(x.name) +
    '</b><small>' +
    esc(subtitle) +
    '</small></span></button>' +
    (removable ? button('choose', 'X', tr('取消选择这条视频'), '', '', x.id) : '') +
    '</div>'
  )
}
function volumeInspector(el) {
  const bySize = [...filtered].sort((a, b) => b.size - a.size).slice(0, 6)
  const volumes = (db.disks || [])
    .map((d) => {
      const used = d.total - d.available
      const ratio = Math.round((used / Math.max(d.total, 1)) * 100)
      return (
        '<div class="volume"><div class="line">' +
        icon('HardDrive', 17) +
        '<b class="ellipsis">' +
        esc(base(d.mount)) +
        '</b>' +
        spacer +
        '<small>' +
        ratio +
        '%</small></div><div class="meter"><i style="width:' +
        ratio +
        '%"></i></div><small>' +
        bytes(d.available) +
        tr(' 可用，共 ') +
        bytes(d.total) +
        '</small></div>'
      )
    })
    .join('')
  summaryInspector(
    el,
    tr('磁盘概览'),
    volumes +
      ('<div class="subhead">' + tr('容量最大的素材') + '</div>') +
      bySize.map((x) => mediaRow(x)).join('') +
      (bySize.length
        ? textBtn('largest', 'ArrowUpRight', tr('查看完整列表'), 'solid')
        : '<p>' + tr('当前范围没有视频') + '</p>')
  )
}
function batchInspector(el) {
  const rows = [...chosen].map((id) => byId.get(id)).filter(Boolean)
  const total = rows.reduce((s, x) => s + (x.meta?.duration || 0), 0)
  const folders = new Set(rows.map((x) => x.folder))
  const common = rows[0]?.tags.filter((t) => rows.every((x) => x.tags.includes(t))) || []
  summaryInspector(
    el,
    tr('所选素材'),
    '<div class="batchCount">' +
      icon('Layers', 22) +
      '<strong>' +
      rows.length +
      (tr.count(rows.length, ' 条视频') + '</strong></div>') +
      ('<dl><dt>' + tr('所在目录') + '</dt><dd>') +
      folders.size +
      (tr(' 个') + '</dd><dt>' + tr('总大小') + '</dt><dd>') +
      bytes(sum(rows, 'size')) +
      ('</dd><dt>' + tr('总时长') + '</dt><dd>') +
      duration(total, true) +
      '</dd></dl>' +
      textBtn('playSelected', 'ListVideo', tr('播放所选视频'), 'primary wide') +
      ('<div class="subhead">' + tr('共同标签') + '</div><div class="chips">') +
      common
        .map(
          (t) =>
            '<button data-act="removeBatchTag" data-key="' +
            esc(t) +
            ('" title="' + tr('从选中视频移除标签') + '">') +
            esc(t) +
            icon('X', 12) +
            '</button>'
        )
        .join('') +
      textBtn('batchTag', 'Plus', tr('添加标签'), 'addTag') +
      '</div>' +
      ('<div class="subhead">' + tr('已选文件 · ')) +
      rows.length +
      '</div>' +
      rows
        .slice(0, 40)
        .map((x) => mediaRow(x, true))
        .join('') +
      (rows.length > 40 ? '<p>' + tr('这里只显示前 40 条。操作预览会列出全部路径。') + '</p>' : '')
  )
}
function summaryMetrics(items) {
  const stat = (label, value) => '<div><small>' + label + '</small><strong>' + value + '</strong></div>'
  return '<div class="stats">' + items.map((a) => stat(...a)).join('') + '</div>'
}
function listHeader() {
  const label = (k, title) =>
    '<button data-act="column" data-key="' +
    k +
    '" class="' +
    (filter.order === k ? 'active' : '') +
    '">' +
    title +
    (filter.order === k ? icon(filter.asc ? 'ArrowUp' : 'ArrowDown', 12) : '') +
    '</button>'
  return (
    '<div class="listhead"><span>' +
    tr('预览') +
    '</span>' +
    label('name', tr('名称 / 路径')) +
    ('<span>' + tr('格式') + '</span><span>' + tr('分辨率') + '</span>') +
    label('size', tr('大小')) +
    label('mtime', tr('修改日期')) +
    '<span></span></div>'
  )
}
