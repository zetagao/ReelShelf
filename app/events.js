'use strict'
function changeFilter(patch, clear = false, smart = '') {
  if (mode === 'player') restoreView('library')
  const sorting = !clear && Object.keys(patch).every((k) => ['order', 'asc'].includes(k))
  const changedScope = clear || 'folder' in patch || 'scope' in patch || 'tag' in patch
  if (changedScope) active = ''
  if (!openingDetail && changedScope) analysisReturn = null
  smartId = smart
  filter = { ...(clear ? Queries.defaultFilter() : filter), ...patch }
  if (!sorting) {
    chosen.clear()
    anchor = ''
  }
  render(true)
  if (sorting) revealFocus()
}
async function edit(kind, value, ids) {
  const result = await call('edit', { ids, kind, value })
  for (const rec of result) if (byId.has(rec.id)) Object.assign(byId.get(rec.id), rec)
  indexLibrary()
  if (mode === 'player') {
    sidebar()
    controls()
    inspector()
    return
  }
  render()
}
function operationIds() {
  if (mode === 'player') return current() ? [playerId] : []
  const ids = chosen.size ? [...chosen] : active ? [active] : []
  const safe = Selection.visible(selectionOrder(), ids)
  if (safe.size !== ids.length || !safe.size) throw Error(tr('所选素材已变化，请重新选择'))
  return [...safe]
}
let pendingIds = [],
  pendingStamps = [],
  planToken,
  renameDraft
function prepareFiles() {
  pendingIds = operationIds()
  pendingStamps = pendingIds.map((id) => byId.get(id).stamp)
}
function renameDialog(revise = false) {
  const first = byId.get(pendingIds[0])
  if (!first) throw Error(tr('素材已变化，请重新选择'))
  const batch = pendingIds.length > 1,
    ext = first.name.slice(first.name.lastIndexOf('.'))
  const original = first.name.slice(0, -ext.length)
  if (!revise) renameDraft = { prefix: batch ? 'Shot_' : original, start: 1 }
  modal(
    batch
      ? tr('批量重命名 · ') + pendingIds.length + tr.count(pendingIds.length, ' 项')
      : tr('重命名视频'),
    '<p>' +
      (batch
        ? tr('按照选中顺序编号，文件扩展名保持不变。')
        : tr('保留扩展名 ') + esc(ext) + tr('。只需修改文件名。')) +
      '</p>' +
      '<label>' +
      (batch ? tr('文件名前缀') : tr('文件名')) +
      '<input id="prefix" value="' +
      esc(renameDraft.prefix) +
      '" maxlength="240"></label>' +
      (batch
        ? '<label>' +
          tr('起始编号') +
          '<input type="number" id="start" min="0" step="1" value="' +
          esc(renameDraft.start) +
          '"></label>'
        : '') +
      '<div class="paths" id="renameExample"></div>',
    textBtn('close', '', tr('取消'), 'solid') + textBtn('planRename', 'Eye', tr('预览名称'), 'primary')
  )
  $('prefix').select()
  renameExample()
}
function renameExample() {
  const prefix = $('prefix').value,
    numbered = pendingIds.length > 1
  const start = numbered ? $('start').valueAsNumber : 1
  renameDraft = { prefix, start }
  if (
    numbered &&
    (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(start + (pendingIds.length - 1)))
  ) {
    $('renameExample').textContent = tr('起始编号须为非负整数，且整组编号不能超出安全范围。')
    return
  }
  $('renameExample').innerHTML = pendingIds
    .slice(0, 3)
    .map((id, i) => {
      const name = byId.get(id)?.name || ''
      const next =
        prefix + (numbered ? String(i + start).padStart(3, '0') : '') + name.slice(name.lastIndexOf('.'))
      return '<div>' + esc(name) + '<br><span>→ ' + esc(next) + '</span></div>'
    })
    .join('')
}
async function plan(op) {
  const visible = mode === 'player' ? [current()].filter(Boolean) : selectionOrder()
  if (Selection.visible(visible, pendingIds).size !== pendingIds.length)
    throw Error(tr('素材列表已改变，请重新选择'))
  const preview = await call('preview', {
    ids: pendingIds,
    stamps: pendingStamps,
    op,
    prefix: $('prefix')?.value,
    numbered: pendingIds.length > 1,
    start: $('start')?.valueAsNumber ?? 1
  })
  if (!preview) return
  planToken = preview.token
  const title = {
    rename: pendingIds.length > 1 ? tr('批量重命名') : tr('重命名视频'),
    trash: tr('移到废纸篓'),
    move: tr('移动文件')
  }[op]
  modal(
    title + ' · ' + preview.rows.length + tr.count(preview.rows.length, ' 项'),
    '<p>' +
      (op === 'trash'
        ? tr('请确认以下原文件可以移入废纸篓。')
        : tr('请核对原路径和目标路径。同名文件不会被覆盖。')) +
      (preview.allCopies ? tr(' 警告：你选中了整组完全相同的文件，本组将不再保留任何副本。') : '') +
      (preview.target ? tr('目标文件夹也将加入扫描范围。') : '') +
      '</p><div class="paths">' +
      preview.rows
        .map(
          ([src, dest]) =>
            '<div>' + esc(src) + (dest ? '<br><span>→ ' + esc(dest) + '</span>' : '') + '</div>'
        )
        .join('') +
      '</div>',
    (op === 'rename' ? textBtn('reviseRename', 'ArrowLeft', tr('返回修改')) + spacer : '') +
      textBtn('close', '', tr('取消'), 'solid') +
      textBtn('apply', 'Check', tr('继续确认'), op === 'trash' ? 'danger' : 'primary')
  )
}
function nameDialog(kind) {
  const smart = kind === 'smart'
  modal(
    smart
      ? tr('保存为智能文件夹')
      : tr('添加标签 · ') + pendingIds.length + tr.count(pendingIds.length, ' 项'),
    '<p>' +
      (smart
        ? tr('保存当前目录、搜索内容、筛选和排序。结果会随资料库更新，重名将替换已有规则。')
        : tr('标签保存在本地索引中。输入标签名或选择一个已有标签。')) +
      '</p><input id="labelInput" maxlength="' +
      (smart ? 50 : 36) +
      '" placeholder="' +
      (smart ? tr('例如：4K 横屏素材') : tr('例如：旅行素材')) +
      '">' +
      (!smart
        ? '<div class="chips">' +
          tagList.map((t) => textBtn('useTag', 'Tag', t, '', t)).join('') +
          '</div>'
        : ''),
    textBtn('close', '', tr('取消'), 'solid') +
      textBtn(smart ? 'confirmSmart' : 'confirmTag', 'Check', smart ? tr('保存') : tr('添加'), 'primary')
  )
}
let queuedClips = []
function openClips(ids) {
  if (!ids?.length) return
  if ($('modal').open) {
    queuedClips.push(...ids)
    return
  }
  const queue = [...new Set(ids)].filter((id) => byId.has(id) && !byId.get(id).offline)
  if (!queue.length) return toast(tr('所选视频不可用'))
  play(queue[0], queue)
}
$('modal').addEventListener('close', () => {
  if (queuedClips.length) openClips(queuedClips.splice(0))
})
async function action(a, k = '') {
  if (Object.hasOwn(shelfCommands, a)) return shelfCommands[a](k)
  if (Object.hasOwn(studioCommands, a)) return studioCommands[a](k)
  const x = mode === 'player' ? current() : selected()
  if (
    mode === 'player' &&
    [
      'step',
      'stepBack',
      'loop',
      'goto',
      'jump',
      'pip',
      'toggle',
      'mute',
      'fit',
      'pan',
      'magnify'
    ].includes(a) &&
    !available()
  )
    return
  switch (a) {
    case 'mode':
      if (k === mode) return
      if (k === 'storage' && analysisReturn) return returnToAnalysis()
      if (k === 'player' && x) return play(x.id)
      if (k === 'player') {
        if (!filtered.length) {
          toast(tr('请先添加或选择一条视频'))
          return
        }
        return play(filtered[0].id)
      }
      restoreView(k, mode === 'player')
      if (k !== 'library') analysisReturn = null
      break
    case 'clearSearch':
      searchInput('')
      $('q').focus()
      break
    case 'searchAll':
      changeFilter({ q: filter.q }, true)
      $('q').focus()
      $('q').select()
      break
    case 'info':
      showInfo = !showInfo
      localStorage[mode === 'player' ? 'playerInfo' : 'info'] = showInfo
      toolbar()
      inspector()
      break
    case 'side':
      if (mode === 'player' && document.body.classList.contains('queueFind')) {
        document.body.classList.remove('queueFind')
        if (queueSearch) searchInput('')
        return
      }
      showSide = !showSide
      localStorage[mode === 'player' ? 'playerSide' : 'side'] = showSide
      sidebar(true)
      toolbar()
      break
    case 'moreFolders': {
      const next = folderLimit
      folderLimit += 100
      $('navigation').innerHTML = navigation()
      watchThumbs($('navigation'))
      $('navigation').children[next]?.focus()
      break
    }
    case 'navTab':
      navTab = k
      folderQuery = ''
      sidebar()
      $('side').scrollTop = 0
      break
    case 'showSpecs':
    case 'showSize':
      if (a === 'showSpecs') localStorage.showSpecs = showSpecs = !showSpecs
      else localStorage.showSize = showSize = !showSize
      updateViewOptions()
      virtual(true)
      revealFocus()
      break
    case 'fold':
      folded.has(k) ? folded.delete(k) : folded.add(k)
      localStorage.foldedGroups = [...folded].join(',')
      sidebar()
      break
    case 'expand':
      opened.has(k) ? opened.delete(k) : opened.add(k)
      sidebar()
      break
    case 'scope':
      changeFilter(
        {
          scope: k,
          order: ['resume', 'history'].includes(k) ? 'last' : k === 'recent' ? 'added' : 'mtime'
        },
        true
      )
      break
    case 'tag':
      changeFilter({ tag: k }, true)
      break
    case 'folder': {
      const found = !!folderQuery
      folderQuery = ''
      if (found) {
        const root = db.roots.find((r) => Queries.inFolder(k, r))
        folded.delete(root && driveRoot(root) ? 'drives' : 'folders')
        let path = k
        while (path && path !== '/') {
          path = path.slice(0, path.lastIndexOf('/')) || '/'
          if (folderIndex.nodes.has(path)) opened.add(path)
        }
      }
      opened.add(k)
      changeFilter({ folder: k }, true)
      if (found) {
        localStorage.foldedGroups = [...folded].join(',')
        document.querySelector('.dir.on')?.scrollIntoView({ block: 'nearest' })
      }
      break
    }
    case 'openFolder':
      opened.add(k)
      openDetail(Queries.folderScope(filter, k, recursive))
      break
    case 'ext':
      openDetail({ ext: k })
      break
    case 'largest':
      openDetail({ order: 'size', asc: false })
      break
    case 'backAnalysis':
      returnToAnalysis()
      break
    case 'column':
      changeFilter({ order: k, asc: k === filter.order ? !filter.asc : k === 'name' })
      break
    case 'grid':
    case 'list':
      layout = localStorage.layout = a
      render(true)
      revealFocus()
      status()
      break
    case 'filter':
      showFilter = !showFilter
      toolbar()
      break
    case 'dropScope':
      if (filter.shelf || filter.vision || filter.topic)
        return changeFilter({
          shelf: '',
          vision: '',
          topic: '',
          scope: 'all',
          folder: '',
          direct: false,
          ...(filter.order === 'custom' ? { order: 'mtime', asc: false } : {})
        })
      changeFilter({ folder: '', scope: 'all', direct: false }, !!smartId)
      break
    case 'dropFilter':
      changeFilter({ [k]: '' })
      break
    case 'reset':
      changeFilter(
        {
          shelf: filter.shelf,
          vision: filter.vision,
          topic: filter.topic,
          folder: filter.folder,
          scope: filter.scope,
          direct: filter.direct,
          q: filter.q,
          order: filter.order,
          asc: filter.asc
        },
        true
      )
      break
    case 'sort':
      changeFilter({ asc: !filter.asc })
      break
    case 'saveSmart':
      if (filter.vision || filter.shelf || filter.topic) throw Error(tr('此范围请通过素材集保存'))
      nameDialog('smart')
      break
    case 'confirmSmart':
      db.smart = await call('saveSmart', { name: $('labelInput').value, filter })
      $('modal').close()
      smartId = db.smart.at(-1).id
      render()
      break
    case 'smart':
      changeFilter(db.smart.find((s) => s.id === k).filter, true, k)
      showFilter = customFilters() > 0
      toolbar()
      break
    case 'remove':
    case 'dropSmart':
      confirmRemoval(a, k)
      break
    case 'confirmRemove':
      if ($('modal').dataset.removing === 'remove') {
        await call('remove', k)
        settings()
        break
      }
      $('modal').close()
      db.smart = await call('dropSmart', k)
      if (smartId === k) {
        smartId = ''
        header()
      }
      sidebar()
      toolbar()
      break
    case 'settings':
      settings()
      break
    case 'returnDevices':
      $('modal').close()
      await call('preferences', 'locations')
      break
    case 'help':
      help()
      break
    case 'close':
      $('modal').close()
      break
    case 'openFiles':
      $('modal').close()
      openClips(await call('openFiles'))
      break
    case 'add':
    case 'home':
    case 'common':
      $('modal').close()
      await call('add', a)
      break
    case 'cancel':
      if (visualController) visualController.abort()
      else await call(a)
      break
    case 'duplicates':
      if (dupMode === 'visual') await checkVisual()
      else if (!visualController) await call(a)
      break
    case 'refreshDrives': {
      const list = await call('refreshDrives')
      toast(
        list.length
          ? tr('检测到 ') + list.length + tr(' 个外接盘')
          : tr('未检测到外接盘，请确认设备已在 Finder 中挂载')
      )
      break
    }
    case 'scanDrive': {
      const drive = db.mountedDrives?.find((d) => d.mount === k)
      if (!drive) throw Error(tr('设备已断开，请刷新外接盘列表'))
      const startMode = mode,
        startFilter = filter
      if (scanningDrive) return
      scanningDrive = k
      sidebar()
      let count
      try {
        count = await call('scanDrive', drive)
      } finally {
        scanningDrive = ''
        if (mode !== 'player') sidebar()
      }
      if (count === null) return
      if (mode === startMode && filter === startFilter && folderIndex.nodes.has(k)) {
        opened.add(k)
        folded.delete('drives')
        changeFilter({ folder: k }, true)
      }
      toast(base(k) + tr(' · 找到 ') + count + tr.count(count, ' 条视频'))
      break
    }
    case 'scan':
      await call(a)
      break
    case 'include':
    case 'exclude':
      await call(a, k)
      if ($('modal').open) settings()
      break
    case 'retry':
      await retry(k)
      break
    case 'proxy':
      if ((await call('proxy', k)) && current()?.id === k) {
        $('error').hidden = true
        movie.src = 'reel://proxy/' + k
        toolbar()
        inspector()
        controls()
      }
      break
    case 'recursive':
      recursive = !recursive
      content()
      break
    case 'fav': {
      const target = byId.get(k) || x
      if (target) await edit('fav', !target.fav, [target.id])
      break
    }
    case 'rate':
      await edit('rating', x.rating === +k ? 0 : +k, [x.id])
      break
    case 'addTag':
    case 'batchTag':
      pendingIds = a === 'batchTag' ? operationIds() : [x.id]
      nameDialog('tag')
      break
    case 'useTag':
      $('labelInput').value = k
      break
    case 'confirmTag': {
      const value = $('labelInput').value.trim()
      if (!value) throw Error(tr('请输入标签名称'))
      await edit('addTag', value, pendingIds)
      $('modal').close()
      break
    }
    case 'removeBatchTag':
      await edit('removeTag', k, operationIds())
      break
    case 'removeTag':
      await edit('removeTag', k, [x.id])
      break
    case 'external':
    case 'reveal':
      await call(a, k || x.id)
      break
    case 'rename':
      prepareFiles()
      renameDialog()
      break
    case 'reviseRename':
      renameDialog(true)
      break
    case 'planRename':
      await plan('rename')
      break
    case 'trash':
    case 'move':
      prepareFiles()
      await plan(a)
      break
    case 'apply': {
      $('modal').close()
      const rows = mode === 'player' ? [current()].filter(Boolean) : selectionOrder()
      if (Selection.visible(rows, pendingIds).size !== pendingIds.length)
        throw Error(tr('选择结果有变化，请重新预览'))
      if (mode === 'player') pause()
      stopHover()
      const result = await call('apply', planToken)
      if (result) {
        if (mode === 'player') back()
        chosen.clear()
        active = result.movedIds[pendingIds[0]] || active
        render()
        revealFocus()
      }
      break
    }
    case 'choose':
      selectActive(k, true)
      break
    case 'selectAll':
      chosen = new Set(selectionOrder().map((x) => x.id))
      content()
      bulk()
      inspector()
      status()
      break
    case 'deselect':
      chosen.clear()
      content()
      bulk()
      inspector()
      status()
      break
    case 'playSelected':
      openClips(operationIds())
      break
    case 'playGroup': {
      const group = displayedGroups.find((g) => g[0].id === k)
      if (group) openClips(group.map((item) => item.id))
      break
    }
    case 'play':
      play(k || x?.id)
      break
    case 'back':
      back()
      break
    case 'toggle':
      if (playing()) pause()
      else resume()
      break
    case 'step':
    case 'stepBack':
      step(a === 'step' ? 1 : -1)
      break
    case 'prev':
    case 'next':
      skip(a === 'prev' ? -1 : 1)
      break
    case 'mute':
      movie.muted = !movie.muted
      if (!movie.muted && !movie.volume) movie.volume = 0.8
      localStorage.muted = movie.muted ? 'yes' : 'no'
      controls()
      break
    case 'continuous':
      continuous = !continuous
      localStorage.continuous = continuous
      document.querySelector('[data-act=continuous]')?.setAttribute('aria-checked', String(continuous))
      break
    case 'detailTab':
      detailTab = k
      inspector()
      $('inspector').scrollTop = 0
      break
    case 'frames':
    case 'seconds':
    case 'scale':
      setTimeScale(a)
      break
    case 'pan':
      viewport.pan()
      break
    case 'fit':
      viewport.reset()
      hud(tr('适合窗口'))
      break
    case 'magnify':
      viewport.zoomIn()
      break
    case 'goto':
      gotoDialog()
      break
    case 'jump': {
      const t = Playback.parseTime($('gotoInput').value, fps(), mediaLength())
      if (t === null) throw Error(tr('时间超出范围，或格式不正确'))
      $('modal').close()
      seek(t)
      break
    }
    case 'loop':
      movie.loop = !movie.loop
      controls()
      hud(movie.loop ? tr('单条循环开启') : tr('单条循环关闭'))
      break
    case 'full':
      await call('fullscreen')
      break
    case 'pip':
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await movie.requestPictureInPicture()
      break
  }
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-act]')
  if (button) {
    button.closest('.popupMenu:popover-open')?.hidePopover()
    action(button.dataset.act, button.dataset.key).catch(report)
    return
  }
  const article = e.target.closest('article')
  if (article) selectActive(article.dataset.id, e.metaKey || e.ctrlKey ? 'cmd' : false, e.shiftKey)
})

$('content').ondblclick = (e) => {
  const el = e.target.closest('article')
  if (el && !e.target.closest('button')) play(el.dataset.id)
}
$('content').onpointermove = hover
$('content').onpointerleave = stopHover
$('content').onscroll = () => {
  if (!scrollFrame)
    scrollFrame = requestAnimationFrame(() => {
      virtual()
      scrollFrame = 0
    })
}
new ResizeObserver(() => {
  virtual()
}).observe($('center'))
document.addEventListener('change', (e) => {
  const t = e.target
  if (t.matches('select')) t.blur()
  if (t.dataset.filter) changeFilter({ [t.dataset.filter]: t.value })
  if (t.id === 'speed') rate(Number(t.value))
  if (t.id === 'order') changeFilter({ order: t.value, asc: ['name', 'custom'].includes(t.value) })
  if (t.id === 'dupMode') {
    dupMode = t.value
    chosen.clear()
    render(true)
  }
  if (t.id === 'storageOrder') {
    storageOrder = t.value
    content()
  }
})
document.addEventListener('input', (e) => {
  const t = e.target
  if (t.id === 'folderQuery') {
    folderQuery = t.value
    folderLimit = 100
    $('navigation').innerHTML = navigation()
    watchThumbs($('navigation'))
    $('side').scrollTop = 0
  }
  if (t.id === 'prefix' || t.id === 'start') renameExample()
  if (t.id === 'q' && !e.isComposing) searchInput(t.value)
  if (t.id === 'zoom') {
    tile = Number(t.value)
    localStorage.tile = tile
    virtual(true)
  }
  if (t.id === 'volume') {
    movie.muted = false
    localStorage.muted = 'no'
    movie.volume = Number(t.value)
    localStorage.volume = movie.volume
    controls()
  }
})
$('q').oncompositionend = () => searchInput($('q').value)
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return
  const k = e.key.toLowerCase(),
    cmd = e.metaKey || e.ctrlKey
  if (cmd && k === 'a' && e.target.matches?.('input:not([type=range]),textarea')) {
    e.preventDefault()
    e.target.select()
    return
  }
  if ($('modal').open) {
    if (k === 'enter' && e.target.matches('input')) $('modal').querySelector('.primary')?.click()
    return
  }
  const menu = document.querySelector('.popupMenu:popover-open')
  if (menu && k === 'escape') {
    e.preventDefault()
    menu.hidePopover()
    return
  }
  if (db && cmd && !e.shiftKey && !e.altKey && ['1', '2', '3', '4'].includes(k)) {
    e.preventDefault()
    e.target.blur?.()
    return action('mode', Object.keys(modes)[Number(k) - 1]).catch(report)
  }
  if (cmd && k === 'f') {
    e.preventDefault()
    menu?.hidePopover()
    if (mode === 'player') {
      if (focusMode) toggleClean(false)
      if (isFull) document.body.classList.add('queueFind')
      if (!showSide) {
        showSide = true
        toolbar()
        sidebar(true)
      }
    }
    $('q').focus()
    $('q').select()
    return
  }
  if (k === 'escape' && mode === 'player' && document.body.classList.contains('queueFind')) {
    e.preventDefault()
    $('q').blur()
    document.body.classList.remove('queueFind')
    if (queueSearch) searchInput('')
    return
  }
  if (menu && ['arrowdown', 'arrowup'].includes(k)) {
    e.preventDefault()
    const items = [...menu.querySelectorAll('button:not(:disabled)')]
    const current = items.indexOf(document.activeElement)
    const next = k === 'arrowdown' ? current + 1 : (current < 0 ? 0 : current) - 1
    items[(next + items.length) % items.length]?.focus()
    return
  }
  if (
    e.target.matches?.('.popupMenu button, button[popovertarget]') &&
    ['enter', ' '].includes(k) &&
    (e.target.matches(':focus-visible') || menu?.contains(e.target))
  ) {
    e.preventDefault()
    e.target.click()
    return
  }
  if (e.target.matches?.('#folderQuery, .folderMatch')) {
    if (k === 'enter' || (k === ' ' && e.target.matches('.folderMatch'))) {
      e.preventDefault()
      const target = e.target.id === 'folderQuery' ? document.querySelector('.folderMatch') : e.target
      if (target) {
        e.target.blur()
        target.click()
      }
      return
    }
    if (k === 'arrowdown' || k === 'arrowup') {
      e.preventDefault()
      const items = [$('folderQuery'), ...document.querySelectorAll('.folderMatch')]
      items[items.indexOf(e.target) + (k === 'arrowdown' ? 1 : -1)]?.focus()
      return
    }
    if (k === 'escape') {
      e.preventDefault()
      folderQuery = ''
      $('folderQuery').blur()
      sidebar()
      return
    }
  }
  // macOS opens a native popup on ArrowDown. Keep arrow navigation in the
  // filter strip, including when applying a filter rebuilds the controls.
  if (
    e.target.matches?.('#filter select') &&
    !cmd &&
    !e.altKey &&
    !e.shiftKey &&
    (k === 'arrowdown' || k === 'arrowup')
  ) {
    e.preventDefault()
    const select = e.target
    const next = select.options[select.selectedIndex + (k === 'arrowdown' ? 1 : -1)]
    if (next) {
      const name = select.dataset.filter
      changeFilter({ [name]: next.value })
      $('filter')
        .querySelector('[data-filter="' + name + '"]')
        ?.focus({ preventScroll: true })
    }
    return
  }
  if (e.target.matches?.('input:not([type=range]),select,textarea')) {
    if (e.target.id === 'q' && k === 'enter') {
      e.preventDefault()
      const target = mode === 'player' ? searchedQueue()[0] : selected()
      if (target) {
        e.target.blur()
        play(target.id)
      }
    }
    if (k === 'escape') {
      e.target.blur()
      if (e.target.id === 'q') searchInput('')
    }
    return
  }
  if (!db) return
  if (
    e.target.matches?.('input[type=range]') &&
    ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end'].includes(k) &&
    e.target.matches(':focus-visible')
  )
    return
  const run = (a) => {
    e.preventDefault()
    action(a).catch(report)
  }
  if (cmd) {
    if (k === 'a' && ['library', 'duplicates'].includes(mode)) run('selectAll')
    return
  }
  if (k === '?') return run('help')
  if (k === 'escape') {
    if (isFull) return run('full')
    if (mode === 'player') return run('back')
    if (mode === 'library' && analysisReturn && !chosen.size) return run('backAnalysis')
    return run('deselect')
  }
  if (mode !== 'player') {
    if (k === 'enter' && e.target.matches?.('button')) return
    if ((k === ' ' || k === 'enter') && active) return run('play')
    if (['library', 'duplicates'].includes(mode) && k.startsWith('arrow')) {
      const stride = mode === 'library' ? columns : 1,
        rows = selectionOrder()
      const dir = { arrowright: 1, arrowleft: -1, arrowup: -stride, arrowdown: stride }[k]
      const target = rows[rows.findIndex((x) => x.id === active) + dir]
      if (target) {
        e.preventDefault()
        selectActive(target.id, false, e.shiftKey)
        revealFocus()
      }
    }
    return
  }
  if (!current()) return
  if (k === 'enter' && e.target.matches?.('button:focus-visible')) return
  if (k === ' ' && e.target.matches?.('button[role=switch]:focus-visible')) return
  if (k === 'home' || k === 'end') {
    e.preventDefault()
    pause()
    seek(k === 'home' ? 0 : Math.max(0, mediaLength() - 1 / fps()))
    return
  }
  if (e.shiftKey && ['arrowleft', 'arrowright'].includes(k)) {
    e.preventDefault()
    seek(movie.currentTime + (k === 'arrowleft' ? -5 : 5))
    return
  }
  const act = {
    ' ': 'toggle',
    enter: 'toggle',
    arrowleft: 'stepBack',
    arrowright: 'step',
    arrowup: 'prev',
    arrowdown: 'next',
    g: 'goto',
    h: 'focusMode',
    r: 'loop',
    f: 'full',
    m: 'mute'
  }[k]
  if (act) return run(act)
  if (k === 'j' || k === 'l') shuttle(k === 'j' ? -1 : 1)
  if (k === 'k') pause()
})
function receive(type, data) {
  if (type === 'language') {
    // Never replace a form while the user is entering a name or confirming a file operation.
    if ($('modal').open) {
      $('modal').addEventListener('close', () => receive(type, data), { once: true })
      return
    }
    tr.apply(data)
    if (!db) return
    $('toast').hidden = true
    render()
    if (mode === 'player' && current()) {
      deck()
      drawRuler()
      if (!$('error').hidden)
        screenError(
          current().offline
            ? tr('请连接原磁盘，然后重新扫描。')
            : tr('当前编码可能不受支持，或原文件已更改。'),
          playerId,
          !!$('error').querySelector('[data-act=proxy]')
        )
    }
    return
  }
  if (type === 'context') return contextAction(data).catch(report)
  if (type === 'pause') {
    workPaused = data
    status()
    return
  }
  if (type === 'clearThumbs') {
    thumbs.clear()
    render()
    return
  }
  if (type === 'drives' && db) {
    db.mountedDrives = data
    if (mode !== 'player' && navTab === 'browse') sidebar()
    return
  }
  if (type === 'openFiles') return openClips(data)
  if (type === 'notice') return toast(data)
  if (type === 'command' && !$('modal').open) return action(data).catch(report)
  if (type === 'full') {
    isFull = data
    document.body.classList.remove('queueFind')
    document.body.classList.toggle('full', isFull)
    toolbar()
    if (mode === 'player') controls()
    return
  }
  if (type === 'task') {
    const changed = task.task !== data.task
    task = data
    if (!data.task) workPaused = false
    if (db) {
      if (!db.items.length) {
        if (changed) content()
        else if (data.task === 'scan') scanProgress()
      }
      status()
    }
    return
  }
  if (type === 'library') {
    if (db && data.revision < db.revision) return
    if (
      db &&
      (data.items.length !== db.items.length ||
        data.items.some((x) => {
          const before = byId.get(x.id)
          return before?.stamp !== x.stamp || !!before?.offline !== !!x.offline
        }))
    ) {
      visualController?.abort()
      visualGroups = []
      visualChecked = false
      visualSkipped = 0
    }
    if (chosen.size) {
      const ids = new Set(data.items.map((x) => x.id))
      for (const id of chosen) if (!ids.has(id)) chosen.delete(id)
    }
    if (db && data.items.some((x) => chosen.has(x.id) && byId.get(x.id)?.stamp !== x.stamp)) {
      chosen.clear()
      anchor = ''
      toast(tr('选中素材发生变化，已取消批量选择'))
    }
    const prior = db?.roots || []
    const priorMedia = current()
    db = data
    if (filter.shelf && !getShelf()) filter = Queries.defaultFilter()
    acknowledgeRevision()
    for (const p of db.roots) if (!prior.includes(p)) opened.add(p)
    indexLibrary()
    if (filter.folder && !folderIndex.nodes.has(filter.folder)) {
      filter.folder = ''
      filter.direct = false
    }
    remaining = db.items.filter((x) => !x.meta && !x.offline).length
    if (mode === 'player' && playerId) {
      playerQueue = playerQueue.filter((id) => byId.has(id))
      if (!current()) {
        if ($('gotoInput') && $('modal').open) $('modal').close()
        back()
        toast(tr('当前素材已从索引移除'))
        return
      }
      if (current().offline && !priorMedia?.offline) screenError(tr('请连接原磁盘，然后重新扫描。'))
      else if (priorMedia?.stamp !== current().stamp) {
        hasPlayed = false
        screenError(tr('文件已发生变化。重新加载后可继续播放。'))
      }
    }
    render()
  }
  if (type === 'meta' && db) {
    for (const [id, m] of data.batch) {
      const x = byId.get(id)
      if (x) x.meta = m
    }
    if (mode === 'player' && data.batch.some(([id]) => id === playerId)) drawRuler()
    remaining = data.remaining
    if (!remaining) {
      indexLibrary()
      render()
    } else {
      if (mode === 'library' && !hoverId) {
        recalc()
        virtual(true)
      }
      if (data.batch.some(([id]) => id === active)) inspector()
      status()
    }
  }
}
async function init() {
  panels.setup()
  for (const el of document.querySelectorAll('[data-i]')) el.innerHTML = icon(el.dataset.i)
  desktop.onUpdate(receive)
  const initial = await call('initial')
  document.body.classList.toggle('mac', initial.platform === 'darwin')
  task = { task: initial.busy }
  receive('library', initial.db)
  await call('ready')
}
document.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if (!$('modal').open) document.body.classList.add('drag')
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drag')
})
document.addEventListener('drop', (e) => {
  e.preventDefault()
  document.body.classList.remove('drag')
  if (!$('modal').open && e.dataTransfer.files.length)
    call('drop', desktop.paths([...e.dataTransfer.files]))
      .then(mode === 'player' ? appendFiles : openClips)
      .catch(report)
})
init().catch(report)
