'use strict'
let compactQueue = localStorage.compactQueue === 'true',
  repeatQueue = localStorage.repeatQueue === 'true',
  shuffleQueue = false,
  originalOrder = [],
  focusMode = false,
  quietTimer,
  showWave = localStorage.wave === 'true',
  stripSize = Number(localStorage.stripSize) || 8,
  stripId = '',
  stripSeq = 0,
  stripFrames = [],
  waveSeq = 0,
  peekSeq = 0,
  peekTimer,
  lastPeek = -1
function playlistActions(list) {
  const total = list.reduce((a, x) => a + (x.meta?.duration || 0), 0)
  const searching = !!queueSearch.trim()
  const source = findShelf(queueSource)
  const actions =
    (searching && list.length
      ? textBtn(
          'saveMatches',
          'ListFilter',
          tr('另存匹配项 · ') + list.length + tr.count(list.length, ' 条')
        )
      : '') +
    textBtn(
      'saveQueue',
      'Save',
      searching
        ? tr('另存全部 · ') + playerQueue.length + tr.count(playerQueue.length, ' 条')
        : tr('另存播放列表')
    ) +
    (source?.kind === 'list' && !searching
      ? textBtn('replaceQueue', 'ListVideo', tr('更新当前播放列表…'))
      : '') +
    textBtn('append', 'Plus', tr('追加视频')) +
    '<hr>' +
    textBtn('compact', compactQueue ? 'Check' : 'Rows3', tr('紧凑列表')) +
    textBtn('shuffle', shuffleQueue ? 'Check' : 'Shuffle', tr('随机播放')) +
    textBtn('repeatQueue', repeatQueue ? 'Check' : 'Repeat', tr('列表循环'))
  return (
    '<div class="qActions"><small title="' +
    (searching ? tr('匹配项总时长') : tr('当前列表总时长')) +
    '">' +
    duration(total, true) +
    '</small>' +
    '<div>' +
    popupMenu('queueMenu', icon('Ellipsis', 14), tr('播放列表选项'), actions) +
    '</div></div>'
  )
}
function syncQueue(follow = false) {
  if (mode !== 'player') return
  document.body.classList.toggle('compactQueue', compactQueue)
  sidebar(follow)
  controls()
  status()
  updateViewOptions()
}
function queueNext(id) {
  if (!current() || id === playerId) return
  playerQueue = playerQueue.filter((k) => k !== id)
  playerQueue.splice(playerQueue.indexOf(playerId) + 1, 0, id)
  queueSearch = ''
  updateSearch()
  syncQueue(true)
  toast(tr('已设为下一条'))
}
function removeQueue(id) {
  const at = playerQueue.indexOf(id)
  if (at < 0) return
  playerQueue.splice(at, 1)
  originalOrder = originalOrder.filter((k) => k !== id)
  if (id === playerId) {
    const near = [...playerQueue.slice(at), ...playerQueue.slice(0, at).reverse()]
    const inView = new Set(
      searchedQueue()
        .filter((x) => !x.offline)
        .map((x) => x.id)
    )
    const next = near.find((k) => inView.has(k)) || near.find((k) => !byId.get(k)?.offline) || near[0]
    if (!inView.has(next)) queueSearch = ''
    if (next) play(next)
    else back()
  } else syncQueue()
  toast(tr('已从本次队列移除，原视频保留'))
}
function queueTarget(list, id, dir, wrap) {
  const i = list.findIndex((x) => x.id === id)
  let skipped = 0
  for (let n = 1; n <= list.length; n++) {
    let j = i + n * dir
    if (j < 0 || j >= list.length) {
      if (!wrap || i < 0) break
      j = (j + list.length) % list.length
    }
    if (!list[j].offline) return { id: list[j].id, skipped }
    skipped++
  }
  return { id: null, skipped }
}
function advanceQueue(dir, auto = false) {
  const q = searchedQueue()
  if (auto && !q.some((x) => x.id === playerId)) return
  const next = queueTarget(q, playerId, dir, repeatQueue)
  if (next.id) play(next.id)
  if (next.skipped)
    toast(
      tr('已跳过 ') +
        next.skipped +
        tr.count(next.skipped, ' 条离线视频') +
        (!next.id ? tr('，没有更多可播放视频') : '')
    )
  else if (!next.id && !auto) hud(dir > 0 ? tr('已是最后一条') : tr('已是第一条'))
}
function resetQueueState() {
  shuffleQueue = false
  originalOrder = []
}
function shuffleOrder() {
  if (!shuffleQueue) {
    originalOrder = playerQueue.slice()
    const others = playerQueue.filter((id) => id !== playerId)
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[others[i], others[j]] = [others[j], others[i]]
    }
    playerQueue = [playerId, ...others]
    continuous = true
    localStorage.continuous = true
  } else {
    const existing = new Set(playerQueue)
    playerQueue = [...new Set([...originalOrder.filter((id) => existing.has(id)), ...playerQueue])]
  }
  shuffleQueue = !shuffleQueue
  syncQueue(true)
}
function appendFiles(ids) {
  if (!ids?.length) return
  if (mode !== 'player') return openClips(ids)
  const n = playerQueue.length
  playerQueue = [...new Set([...playerQueue, ...ids])]
  queueSearch = ''
  updateSearch()
  syncQueue()
  toast(
    playerQueue.length === n
      ? tr('这些视频已在播放列表中')
      : tr('已追加 ') + (playerQueue.length - n) + tr.count(playerQueue.length - n, ' 条视频')
  )
}
function toggleClean(enable) {
  if (enable) document.body.classList.remove('queueFind')
  focusMode = enable
  document.body.classList.toggle('focusMode', enable)
  wakeControls()
  updateViewOptions()
}
function wakeControls() {
  clearTimeout(quietTimer)
  document.body.classList.remove('quiet')
  if (focusMode && mode === 'player')
    quietTimer = setTimeout(() => {
      if (
        !movie.paused &&
        !dragging &&
        !$('modal').open &&
        !document.querySelector(':popover-open,#deck:hover')
      )
        document.body.classList.add('quiet')
    }, 2100)
}
document.addEventListener('pointermove', () => {
  if (focusMode) wakeControls()
})
document.addEventListener(
  'keydown',
  (e) => {
    if (!focusMode) return
    wakeControls()
    if (e.key === 'Escape' && !$('modal').open && !document.querySelector(':popover-open')) {
      e.preventDefault()
      e.stopImmediatePropagation()
      toggleClean(false)
    }
  },
  true
)
movie.addEventListener('play', wakeControls)
movie.addEventListener('pause', wakeControls)
function peek(p) {
  if (dragging || !current()) return
  const box = $('framePeek')
  if (!box) return
  const id = playerId,
    seq = ++peekSeq
  clearTimeout(peekTimer)
  box.style.left = 'clamp(83px,' + p * 100 + '%,calc(100% - 83px))'
  if (!box.hidden && Math.abs(lastPeek - p) * mediaLength() < 0.1) return
  box.hidden = true
  peekTimer = setTimeout(async () => {
    try {
      const [frame] = await call('frames', { id, ratios: [p] })
      if (seq !== peekSeq || id !== playerId || !box.isConnected || $('scrub').hidden) return
      box.src = frame.src
      box.hidden = false
      lastPeek = p
    } catch {
      if (seq === peekSeq) box.hidden = true
    }
  }, 145)
}
function stopPeek() {
  clearTimeout(peekTimer)
  peekSeq++
  if ($('framePeek')) $('framePeek').hidden = true
  lastPeek = -1
}
async function drawAudio() {
  const seq = ++waveSeq,
    canvas = $('waveform')
  if (!canvas) return
  const state = $('waveState')
  const message = (label) => {
    state.textContent = label
    state.hidden = !label
  }
  message('')
  canvas.hidden = true
  if (!showWave || !current() || current().offline) return
  if (current().meta?.audio === '') return message(tr('此视频没有音轨'))
  message(tr('正在生成音频波形…'))
  try {
    const data = await call('waveform', playerId)
    if (seq !== waveSeq || !canvas.isConnected) return
    if (!data.length) return message(tr('没有可用的音频波形'))
    message('')
    canvas.width = data.length
    canvas.height = 46
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#71b3d9'
    for (let i = 0; i < data.length; i++) {
      const h = Math.max(1, Math.round((data[i] / 255) * 45))
      ctx.fillRect(i, (46 - h) / 2, 1, h)
    }
    canvas.hidden = false
  } catch {
    if (seq === waveSeq) message(tr('无法读取音频波形'))
  }
}
async function showStrip(id = stripId) {
  const x = byId.get(id)
  if (!x || x.offline) throw Error(tr('请先连接原盘'))
  stripId = id
  const seq = ++stripSeq
  if (mode === 'player') pause()
  const counts = [4, 8, 12]
  if (!counts.includes(stripSize)) stripSize = 8
  modal(
    tr('胶片条 · ') + x.name,
    '<div class="stripOptions">' +
      counts
        .map((n) =>
          textBtn('stripCount', 'Film', n + tr(' 帧'), n === stripSize ? 'primary' : 'solid', n)
        )
        .join('') +
      '</div>' +
      ('<div id="stripFrames" aria-live="polite"><p>' +
        tr('正在读取画面…') +
        '</p></div><p class="hint" id="stripHint">' +
        tr('点击画面从这里播放，点击图片下的书签设为视频封面。') +
        '</p>'),
    textBtn('posterReset', 'RotateCw', tr('自动选帧'), 'solid') +
      (playerId === id && available()
        ? textBtn('posterCurrent', 'Bookmark', tr('使用当前帧'), 'solid')
        : '') +
      textBtn('close', '', tr('关闭'), 'solid')
  )
  const ratios = Array.from({ length: stripSize }, (_, i) => (i + 0.5) / stripSize)
  try {
    const frames = await call('frames', { id, ratios })
    if (seq !== stripSeq || !$('stripFrames')) return
    stripFrames = frames
    $('stripFrames').innerHTML = frames
      .map(
        ({ src, time }, i) =>
          '<div><button data-act="stripPlay" data-key="' +
          i +
          ('" title="' + tr('从此处播放') + '"><img alt="' + tr('画面 ')) +
          (i + 1) +
          '" src="' +
          src +
          '"></button><div><small>' +
          duration(time) +
          (x.meta?.fps ? ' · ' + Math.round(time * x.meta.fps) + ' f' : '') +
          '</small>' +
          button('stripPoster', 'Bookmark', tr('用作封面'), '', '', i) +
          '</div></div>'
      )
      .join('')
  } catch (e) {
    if (seq !== stripSeq || !$('stripFrames')) return
    $('stripFrames').innerHTML = '<p>' + esc(e.message) + '</p>'
    $('stripHint').innerHTML =
      textBtn('strip', 'RefreshCw', tr('重试'), 'solid', id) + tr('　请检查磁盘连接、文件完整性和编码。')
  }
}
async function setPoster(ratio) {
  thumbs.clear()
  await call('poster', { id: stripId, ratio })
  $('modal').close()
  toast(ratio === null ? tr('已恢复自动选帧') : tr('已更新视频封面'))
}
function stripPlay(n) {
  const t = stripFrames[n].time
  $('modal').close()
  if (playerId === stripId && available()) {
    seek(t)
    resume()
    return
  }
  play(stripId)
  const id = stripId
  movie.addEventListener(
    'loadedmetadata',
    () => {
      if (playerId === id) seek(t)
    },
    { once: true }
  )
}
let pendingListUpdate
function confirmListUpdate() {
  const record = findShelf(queueSource)
  if (record?.kind !== 'list' || queueSearch.trim()) return
  const prior = new Set(record.ids),
    next = new Set(playerQueue)
  const removed = record.ids.filter((id) => !next.has(id)).length
  const added = playerQueue.filter((id) => !prior.has(id)).length
  if (!removed && !added && record.ids.every((id, i) => id === playerQueue[i]))
    return toast(tr('播放列表没有变化'))
  pendingListUpdate = { id: record.id, before: record.ids.slice(), ids: playerQueue.slice() }
  modal(
    tr('更新播放列表？'),
    '<div class="location">' +
      esc(record.name) +
      ('</div><p>' + tr('将按当前队列顺序保存 ')) +
      playerQueue.length +
      tr.count(playerQueue.length, ' 条视频。') +
      (added || removed
        ? tr('新增 ') + added + tr.count(added, ' 条，从原列表移除 ') + removed + tr(' 条。')
        : tr('只调整播放顺序。')) +
      (tr('磁盘上的文件会保留。') + '</p>'),
    textBtn('close', '', tr('取消'), 'solid') +
      textBtn('confirmListUpdate', 'Save', tr('确认更新'), 'primary')
  )
}
const studioCommands = {
  saveQueue: () => shelfDialog('list', playerQueue.slice()),
  saveMatches: () =>
    shelfDialog(
      'list',
      searchedQueue().map((x) => x.id)
    ),
  replaceQueue: confirmListUpdate,
  confirmListUpdate: async () => {
    const draft = pendingListUpdate
    if (!draft || queueSource !== draft.id) throw Error(tr('播放列表已变化，请重新操作'))
    await mutateShelf({ op: 'replace', ...draft })
    pendingListUpdate = null
    $('modal').close()
    toast(tr('已更新播放列表'))
  },
  append: async () => appendFiles(await call('openFiles')),
  locate: () => {
    queueSearch = ''
    showSide = true
    updateSearch()
    toolbar()
    syncQueue(true)
    document.querySelector('.qrow.on')?.scrollIntoView({ block: 'center' })
  },
  compact: () => {
    compactQueue = !compactQueue
    localStorage.compactQueue = compactQueue
    syncQueue(true)
  },
  shuffle: shuffleOrder,
  repeatQueue: () => {
    repeatQueue = !repeatQueue
    localStorage.repeatQueue = repeatQueue
    if (repeatQueue) {
      continuous = true
      localStorage.continuous = true
    }
    syncQueue()
  },
  focusMode: () => toggleClean(!focusMode),
  wave: () => {
    showWave = !showWave
    localStorage.wave = showWave
    updateViewOptions()
    drawAudio()
    if (!showWave) call('waveform', null).catch(() => {})
  },
  strip: (k) => showStrip(k || current()?.id || active),
  stripCount: (k) => {
    stripSize = Number(k)
    localStorage.stripSize = stripSize
    return showStrip()
  },
  stripPoster: (k) =>
    setPoster(
      Math.min(1, stripFrames[k].time / (byId.get(stripId).meta?.duration || mediaLength() || 1))
    ),
  posterReset: () => setPoster(null),
  posterCurrent: () => setPoster(movie.currentTime / mediaLength()),
  stripPlay,
  nativePlay: () => contextAction({ op: 'native', ids: [playerId] }),
  collapseInfo: (k) => {
    const section = document.querySelector('#inspector .' + k)
    if (!section) return
    localStorage['collapse.' + k] = section.classList.toggle('collapsed')
    section
      .querySelector('button')
      .setAttribute('aria-expanded', String(!section.classList.contains('collapsed')))
  }
}
function inspectorExtras(el, x) {
  if (!x) return
  const tags = el.querySelector('.chips')
  if (tags) {
    tags.insertAdjacentHTML(
      'afterend',
      '<div class="line extraTools">' +
        (x.offline ? '' : textBtn('strip', 'Film', tr('胶片条'), 'solid', x.id)) +
        textBtn('collect', 'FolderHeart', tr('添加到…'), 'solid') +
        '</div>' +
        (x.vision
          ? '<div class="machineTags"><h3>' +
            tr('画面分类') +
            '</h3><div class="chips">' +
            [...x.vision.tags.map(tr), ...x.vision.labels.slice(0, 3)]
              .map((t) => '<small>' + esc(t) + '</small>')
              .join('') +
            '</div><p>' +
            esc(x.vision.text) +
            '</p></div>'
          : '')
    )
  }
  for (const k of ['videoFields', 'fileFields']) {
    const section = el.querySelector('.' + k),
      title = section?.querySelector('h3')
    if (!title) continue
    const closed = localStorage['collapse.' + k] === 'true'
    section.classList.toggle('collapsed', closed)
    title.innerHTML = button(
      'collapseInfo',
      'ChevronDown',
      title.textContent,
      'foldDetail',
      title.textContent,
      k
    )
    title.firstChild.setAttribute('aria-expanded', String(!closed))
  }
}
