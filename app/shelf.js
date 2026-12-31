'use strict'
const shelfLabels = tr.group({ set: '素材集', list: '播放列表', version: '版本组' })
const shelfIcons = { set: 'FolderHeart', list: 'ListVideo', version: 'Layers' }
const findShelf = (id) => db.shelves?.find((g) => g.id === id)
const getShelf = () => findShelf(filter.shelf)
let stacked = localStorage.stackVersions === 'true',
  stackBadges = new Map()
let setDraft,
  groupSuggestions = [],
  visionRank = [],
  visionEpoch = 0,
  workPaused = false
function orderedItems() {
  const group = getShelf()
  let items = filter.shelf ? (group?.ids || []).map((id) => byId.get(id)).filter(Boolean) : db.items
  if (filter.topic) items = items.filter((x) => x.vision?.tags.includes(filter.topic))
  if (filter.vision) {
    const allowed = new Set(items.map((x) => x.id))
    items = visionRank.filter((id) => allowed.has(id)).map((id) => byId.get(id))
  }
  stackBadges.clear()
  if (filter.order === 'custom') {
    const now = Date.now()
    const result = items.filter((x) => Queries.matches(x, filter, now))
    return filter.asc ? result : result.reverse()
  }
  const rows = Queries.query(items, filter)
  if (!stacked || mode !== 'library' || layout !== 'grid' || filter.shelf || filter.vision) return rows
  const visible = new Set(rows.map((x) => x.id)),
    hidden = new Set()
  for (const g of db.shelves.filter((x) => x.kind === 'version')) {
    const matches = g.ids.filter((id) => visible.has(id) && !hidden.has(id) && !stackBadges.has(id))
    if (matches.length < 2) continue
    const top = matches.includes(g.cover) ? g.cover : matches[0]
    stackBadges.set(top, { id: g.id, count: matches.length })
    for (const id of matches) if (id !== top) hidden.add(id)
  }
  return rows.filter((x) => !hidden.has(x.id))
}
function shelfNav() {
  const all = db.shelves || []
  function renderGroup(g, indent = false) {
    const thumbId = g.cover || g.ids[0]
    const x = byId.get(thumbId)
    return (
      '<button class="navrow shelfRow ' +
      (filter.shelf === g.id ? 'on ' : '') +
      (indent ? 'nested' : '') +
      '" data-act="shelf" data-key="' +
      esc(g.id) +
      '" title="' +
      esc(g.name) +
      '">' +
      (x ? thumb(x) : icon(shelfIcons[g.kind], 15)) +
      '<span>' +
      esc(g.name) +
      '</span><small>' +
      g.ids.length +
      '</small></button>'
    )
  }
  const bucket = (kind, extra = '') => {
    const records = all.filter((g) => g.kind === kind)
    const rows = records
      .filter((g) => !g.parent)
      .map(
        (g) =>
          renderGroup(g) +
          records
            .filter((c) => c.parent === g.id)
            .map((c) => renderGroup(c, true))
            .join('')
      )
      .join('')
    return group(
      'shelf-' + kind,
      shelfLabels[kind],
      rows,
      extra + button('shelfNew', 'Plus', tr('新建') + shelfLabels[kind], '', '', kind)
    )
  }
  const tally = new Map()
  for (const x of db.items)
    for (const tag of x.vision?.tags || []) tally.set(tag, (tally.get(tag) || 0) + 1)
  const categories = [...tally]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([k, n]) => row('topic', k, 'ScanSearch', tr(k), n, k === filter.topic))
    .join('')
  return (
    bucket('set') +
    bucket('list') +
    bucket('version', button('suggestVersions', 'Wand2', tr('按文件名查找版本'))) +
    (categories
      ? group('vision', tr('画面分类'), categories, button('visualQuery', 'Search', tr('搜索画面')))
      : '')
  )
}
function openShelf(id) {
  const group = findShelf(id)
  if (!group) throw Error(tr('未找到分组'))
  if (mode !== 'library') restoreView('library')
  folded.delete('shelf-' + group.kind)
  localStorage.foldedGroups = [...folded].join(',')
  folderQuery = ''
  navTab = 'browse'
  changeFilter({ shelf: id, order: 'custom', asc: true }, true)
  document.querySelector('.shelfRow.on')?.scrollIntoView({ block: 'nearest' })
}
function shelfDialog(kind = 'set', ids = [], record = null, name = '') {
  setDraft = { kind, ids: [...ids], record }
  const parents = (db.shelves || []).filter((g) => g.kind === 'set' && !g.parent && g.id !== record?.id)
  const canParent = !record || !db.shelves.some((g) => g.parent === record.id)
  modal(
    (record ? tr('编辑') : tr('新建')) + shelfLabels[kind],
    '<label>' +
      tr('名称') +
      '<input id="shelfName" maxlength="64" value="' +
      esc(record?.name || name) +
      ('" placeholder="' + tr('输入名称') + '"></label>') +
      (kind === 'set' && parents.length && canParent
        ? '<label>' +
          tr('上级素材集') +
          '<select id="shelfParent">' +
          options(
            { '': tr('无'), ...Object.fromEntries(parents.map((g) => [g.id, g.name])) },
            record?.parent
          ) +
          '</select></label>'
        : '') +
      '<p class="hint">' +
      (ids.length ? tr('包含 ') + ids.length + tr.count(ids.length, ' 条视频。') : '') +
      tr('分组只保存引用，原视频留在原处。') +
      (kind === 'version' ? tr('首条为主要版本，可右键更换。') : '') +
      '</p>',
    textBtn('close', '', tr('取消'), 'solid') + textBtn('shelfSave', 'Check', tr('保存'), 'primary')
  )
  $('shelfName').select()
}
function collectDialog(ids) {
  if (!ids.length) throw Error(tr('请选择视频'))
  setDraft = { ids: [...ids] }
  const list = Object.keys(shelfLabels)
    .map((kind) => {
      const rows = db.shelves.filter((g) => g.kind === kind)
      if (!rows.length) return ''
      return (
        '<h3>' +
        shelfLabels[kind] +
        '</h3>' +
        rows
          .map((g) => {
            const label = (findShelf(g.parent)?.name ? findShelf(g.parent).name + ' / ' : '') + g.name
            return textBtn('shelfAdd', shelfIcons[kind], label + '　' + g.ids.length, 'pickShelf', g.id)
          })
          .join('')
      )
    })
    .join('')
  modal(
    tr('添加 ') + ids.length + tr.count(ids.length, ' 条视频'),
    list || '<p>' + tr('创建分组后，视频可以同时加入不同的素材集或播放列表。') + '</p>',
    textBtn('newFor', 'FolderPlus', tr('新建素材集'), 'solid', 'set') +
      textBtn('newFor', 'ListVideo', tr('新建播放列表'), 'solid', 'list') +
      (ids.length >= 2 ? textBtn('newFor', 'Layers', tr('新建版本组'), 'solid', 'version') : '')
  )
}
async function mutateShelf(payload) {
  const result = await call('editShelf', payload)
  if (payload.op === 'delete' && filter.shelf === payload.id) changeFilter({}, true)
  if (payload.op === 'sort' && filter.shelf === payload.id) changeFilter({ order: 'custom', asc: true })
  return result
}
function suggestVersions() {
  const groups = new Map()
  for (const x of filtered) {
    const title = x.name.replace(/\.[^.]+$/, '')
    const name = title.replace(
      /(?:[ ._\-]+(?:v(?:er)?\d+(?:\.\d+)?|原速|原片|调色|修复|最终版?|定稿|初稿|剪辑版?|修改版?|版本\d+|final\d*|edit\d*|grade\d*|1080p|4k))+$/i,
      ''
    )
    const key = x.folder + '\n' + name.toLowerCase()
    if (!groups.has(key)) groups.set(key, { name, ids: [], changed: false })
    const g = groups.get(key)
    g.ids.push(x.id)
    g.changed ||= name !== title
  }
  groupSuggestions = [...groups.values()].filter(
    (g) =>
      g.changed &&
      g.ids.length > 1 &&
      !db.shelves.some((s) => s.kind === 'version' && g.ids.every((id) => s.ids.includes(id)))
  )
  const rows = groupSuggestions
    .slice(0, 80)
    .map(
      (g, i) =>
        '<div class="versionCandidate"><strong>' +
        esc(g.name) +
        '</strong>' +
        button('acceptVersion', 'Plus', tr('确认归组'), 'solid', tr('归组'), i) +
        '<div>' +
        g.ids.map((id) => esc(byId.get(id).name)).join('<br>') +
        '</div></div>'
    )
    .join('')
  modal(
    tr('查找版本 · ') + groupSuggestions.length + tr.count(groupSuggestions.length, ' 组'),
    '<p>' +
      tr('根据当前结果中同目录视频的版本号、调色、修复和最终版等后缀识别。确认后才会创建版本组。') +
      '</p>' +
      (rows || '<p>' + tr('没有新的候选。可以多选视频后右键归组。') + '</p>')
  )
}
function visualDialog() {
  const n = db.items.filter((x) => x.vision).length
  if (!n) {
    modal(
      tr('本地画面搜索'),
      '<div class="sceneIntro">' +
        icon('ScanSearch', 28) +
        ('<div><strong>' +
          tr('先选择要分析的文件夹') +
          '</strong><p>' +
          tr('分析后可搜场景、物体或画面中的文字，例如“办公室”“夜景”。') +
          '</p></div></div>') +
        ('<p class="hint">' +
          tr('每条视频最多抽取四帧。分析仅在本机进行，可以暂停。短暂出现的画面可能漏检。') +
          '</p>'),
      textBtn('close', '', tr('取消'), 'solid') +
        (db.roots.length
          ? textBtn('visionPrefs', 'FolderSearch', tr('选择分析目录'), 'primary')
          : textBtn('add', 'FolderPlus', tr('添加文件夹'), 'primary'))
    )
    return
  }
  modal(
    tr('本地画面搜索'),
    '<p>' +
      tr('已分析 ') +
      n +
      ' / ' +
      db.items.length +
      (tr(' 条视频。使用关键帧分类、画面文字和本机语义匹配。结果可能漏掉短暂动作。') + '</p>') +
      ('<input id="sceneText" type="search" aria-label="' +
        tr('搜索画面或画面中的文字') +
        '" placeholder="' +
        tr('例如　办公室双人、灰衣、夜晚城市') +
        '" value="') +
      esc(filter.vision || '') +
      '">' +
      ('<p class="hint">' + tr('只搜索已建立画面索引的素材。可在设置中选择目录，随时暂停。') + '</p>'),
    textBtn('visionPrefs', 'Settings2', tr('管理画面索引'), 'solid') +
      textBtn('findScene', 'Search', tr('搜索画面'), 'primary')
  )
  $('sceneText').select()
}
async function contextAction({ op, ids = [], shelf, folder, value }) {
  if ($('modal').open) return
  const id = ids[0]
  if (ids.some((k) => !byId.has(k))) throw Error(tr('视频已变化，请重新选择'))
  switch (op) {
    case 'branch':
      return call('scanBranch', folder)
    case 'devices':
      return call('preferences', 'locations')
    case 'relink':
      return call('relink', folder)
    case 'vision':
      await call('preferences', 'vision')
      return call('analyzeScope', folder)
    case 'renameSet':
      return shelfDialog(findShelf(shelf).kind, [], findShelf(shelf))
    case 'deleteSet':
      return modal(
        tr('删除「') + findShelf(shelf).name + tr('」？'),
        '<p>' + tr('仅删除分组，保留所有视频和个人标签。') + '</p>',
        textBtn('close', '', tr('取消'), 'solid') +
          textBtn('shelfDelete', 'Trash2', tr('删除分组'), 'danger', shelf)
      )
    case 'play':
      return play(id, ids.length > 1 ? ids : null)
    case 'native':
      if (mode === 'player') pause()
      return call('nativePlay', { id, start: playerId === id ? movie.currentTime : 0 })
    case 'next':
      return queueNext(id)
    case 'removeQueue':
      return removeQueue(id)
    case 'collectFolder':
      return collectDialog(db.items.filter((x) => Queries.inFolder(x.folder, folder)).map((x) => x.id))
    case 'collect':
      return collectDialog(ids)
    case 'version':
      return shelfDialog('version', ids)
    case 'cover':
      return mutateShelf({ op: 'cover', id: shelf, cover: id })
    case 'detach':
      return mutateShelf({ op: 'remove', id: shelf, ids })
    case 'strip':
      return showStrip(id)
    case 'fav':
      return edit('fav', value, ids)
    case 'tag':
      pendingIds = ids
      return nameDialog('tag')
    case 'rename':
    case 'move':
    case 'trash':
      if (mode === 'player') return
      if (Selection.visible(selectionOrder(), ids).size !== ids.length) throw Error(tr('选择已过期'))
      chosen = new Set(ids)
      active = id
      render()
      return action(op)
  }
}
function stackBadge(id) {
  const g = stackBadges.get(id)
  return g ? button('shelf', 'Layers', tr('展开版本组'), 'stackBadge', g.count + tr(' 版'), g.id) : ''
}
const shelfCommands = {
  stackVersions: () => {
    stacked = !stacked
    localStorage.stackVersions = stacked
    render(true)
  },
  preferences: () => call('preferences', 'locations'),
  visionPrefs: () => {
    $('modal').close()
    return call('preferences', 'vision')
  },
  pauseWork: () => call('pauseWork'),
  visualQuery: visualDialog,
  findScene: async () => {
    const q = $('sceneText').value.trim()
    if (!q) throw Error(tr('请输入画面描述'))
    const epoch = ++visionEpoch
    $('modal').querySelector('.primary').disabled = true
    try {
      const ids = await call('searchVision', q)
      if (epoch !== visionEpoch || !$('modal').open || !$('sceneText')) return
      visionRank = ids
      $('modal').close()
      if (mode !== 'library') restoreView('library')
      changeFilter({ vision: q, order: 'custom', asc: true }, true)
    } finally {
      const b = $('modal').querySelector('.primary')
      if (b) b.disabled = false
    }
  },
  topic: (k) => {
    if (mode !== 'library') restoreView('library')
    changeFilter({ topic: k }, true)
  },
  shelf: openShelf,
  shelfNew: (k) =>
    k === 'version' && !chosen.size
      ? suggestVersions()
      : shelfDialog(k, k === 'version' ? [...chosen] : []),
  shelfDelete: async (id) => {
    await mutateShelf({ id, op: 'delete' })
    $('modal').close()
  },
  shelfSave: async () => {
    const { record, kind, ids } = setDraft
    const id = await mutateShelf({
      op: record ? 'rename' : 'new',
      id: record?.id,
      kind,
      ids,
      name: $('shelfName').value,
      parent: $('shelfParent')?.value || ''
    })
    $('modal').close()
    if (mode !== 'player') openShelf(id)
    else toast(tr('已保存「') + findShelf(id).name + tr('」'))
  },
  newFor: (k) => shelfDialog(k, setDraft.ids),
  shelfAdd: async (id) => {
    await mutateShelf({ op: 'add', id, ids: setDraft.ids })
    $('modal').close()
    toast(tr('已加入「') + findShelf(id).name + tr('」'))
  },
  collect: () => collectDialog(operationIds()),
  suggestVersions,
  acceptVersion: (k) => {
    const g = groupSuggestions[k]
    shelfDialog('version', g.ids, null, g.name)
  },
  shelfPlay: (k) => {
    const g = findShelf(k)
    if (g?.ids.length)
      play(
        g.ids.find((id) => !byId.get(id)?.offline) || g.ids[0],
        g.ids.slice(),
        g.kind === 'list' ? g.id : ''
      )
  }
}
document.addEventListener('contextmenu', (event) => {
  const t = event.target
  const card = t.closest('article[data-id]'),
    row = t.closest('.qrow'),
    folder = t.closest('[data-act=folder]'),
    shelf = t.closest('[data-act=shelf]')
  if (!card && !row && !folder && !shelf) return
  event.preventDefault()
  const id = card?.dataset.id || row?.dataset.key
  const ids = id ? (card && chosen.has(id) ? [...chosen] : [id]) : []
  call('contextMenu', {
    ids,
    folder: folder?.dataset.key,
    shelf: shelf?.dataset.key || (card ? filter.shelf : ''),
    queue: !!row,
    current: playerId
  }).catch(report)
})

// A thumbnail starts a system file drag. Row text and card captions stay in
// the web view so a reorder never writes to the filesystem.
let dragItems, dragMark
function clearDrag() {
  dragMark?.classList.remove('dropOver', 'afterDrop')
  dragMark = null
}
document.addEventListener('dragstart', (e) => {
  const el = e.target.closest('article[data-id],.qrow,[data-thumb]')
  if (!el) return
  const id = el.dataset.id || el.dataset.key || el.dataset.thumb
  if (!byId.has(id)) return
  const ids = mode !== 'player' && chosen.has(id) ? [...chosen] : [id]
  if (e.altKey || (el.dataset.thumb && !el.closest('.qrow'))) {
    e.preventDefault()
    if (ids.some((id) => byId.get(id)?.offline)) return toast(tr('只可拖出在线素材'))
    desktop.drag(ids)
    return
  }
  dragItems = ids
  e.dataTransfer.effectAllowed = 'copyMove'
  e.dataTransfer.setData('application/x-reelshelf-ids', JSON.stringify(ids))
})
function dropTarget(e) {
  if (!dragItems || !e.dataTransfer.types.includes('application/x-reelshelf-ids')) return null
  return e.target.closest('[data-act=shelf],.qrow,' + (getShelf() ? 'article[data-id],' : '') + '#queue')
}
document.addEventListener('dragover', (e) => {
  const target = dropTarget(e)
  clearDrag()
  if (!target) return
  e.preventDefault()
  e.dataTransfer.dropEffect = target.matches('[data-act=shelf]') ? 'copy' : 'move'
  const rect = target.getBoundingClientRect()
  target.classList.add('dropOver')
  if (!target.matches('[data-act=shelf]') && e.clientY > rect.y + rect.height / 2)
    target.classList.add('afterDrop')
  dragMark = target
  const pane = target.closest('#side,#content')
  const box = pane?.getBoundingClientRect()
  if (box && e.clientY > box.bottom - 24) pane.scrollTop += 14
  if (box && e.clientY < box.top + 72) pane.scrollTop -= 14
})
document.addEventListener('dragend', () => {
  dragItems = null
  clearDrag()
})
document.addEventListener('drop', (e) => {
  const target = dropTarget(e)
  if (!target) return
  e.preventDefault()
  const after = target.classList.contains('afterDrop')
  const ids = dragItems
  clearDrag()
  dragItems = null
  if (target.matches('[data-act=shelf]')) {
    mutateShelf({ op: 'add', id: target.dataset.key, ids })
      .then(() => toast(tr('已添加到分组')))
      .catch(report)
    return
  }
  const queue = mode === 'player'
  const source = queue ? playerQueue : getShelf()?.ids
  const id = target.dataset.key || target.dataset.id
  if (!source || ids.includes(id)) return
  const remaining = source.filter((k) => !ids.includes(k))
  let at = remaining.indexOf(id)
  if (at === -1) at = remaining.length
  else if (after) at++
  if (queue) {
    remaining.splice(at, 0, ...ids)
    playerQueue = remaining
    resetQueueState()
    syncQueue()
  } else mutateShelf({ op: 'sort', id: filter.shelf, ids, before: remaining[at] || '' }).catch(report)
})
