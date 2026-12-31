'use strict'
const movie = $('movie')
let reverseTimer,
  reverseSpeed = 0,
  playerQueue = [],
  queueSource = '',
  isFull = false,
  returnMode = 'library',
  lastSave = 0,
  hudTimer,
  frameHandle,
  dragging = false,
  hasPlayed = false
movie.volume = Math.min(1, Math.max(0, Number(localStorage.volume ?? 0.8)))
movie.muted = localStorage.muted === 'yes'
const queueList = () =>
  playerQueue.length ? playerQueue.map((id) => byId.get(id)).filter(Boolean) : filtered
function searchedQueue() {
  if (!queueSearch.trim()) return queueList()
  return queueList().filter((x) => Queries.matches(x, { q: queueSearch }, Date.now()))
}
const fps = () => current()?.meta?.fps || 30
const mediaLength = () =>
  Number.isFinite(movie.duration) ? movie.duration : current()?.meta?.duration || 0
const playing = () => !movie.paused || !!reverseSpeed
let wasPlaying = false,
  previousPanes
const available = () =>
  mode === 'player' &&
  !!current() &&
  !current().offline &&
  $('error').hidden &&
  !!movie.readyState &&
  !movie.error
function updateAvailability() {
  const enabled = available()
  for (const el of document.querySelectorAll(
    '#deck button:not([data-act=prev],[data-act=next],[data-act=full]),#deck select,#deck input,#bar [data-act=pip]'
  )) {
    el.disabled = !enabled
  }
  if ($('timeline')) {
    $('timeline').setAttribute('aria-disabled', String(!enabled))
    $('timeline').tabIndex = enabled ? 0 : -1
  }
  $('deck').classList.toggle('unavailable', !enabled)
  $('deck').querySelector('[data-act=mute]')?.setAttribute('aria-pressed', String(movie.muted))
  $('deck').querySelector('[data-act=toggle]')?.setAttribute('aria-pressed', String(playing()))
}
function gotoDialog() {
  pause()
  modal(
    tr('跳转到指定时间'),
    '<p>' +
      tr('输入分:秒、时:分:秒或秒数，例如 01:30 或 90.5。') +
      '</p><input id="gotoInput" aria-label="' +
      tr('播放时间') +
      '" value="' +
      duration(movie.currentTime) +
      '">',
    textBtn('close', '', tr('取消'), 'solid') + textBtn('jump', 'CornerDownLeft', tr('跳转'), 'primary')
  )
  $('gotoInput').select()
}
function hud(text) {
  $('hud').hidden = false
  $('hud').textContent = text
  clearTimeout(hudTimer)
  hudTimer = setTimeout(() => ($('hud').hidden = true), 950)
}
function updateHistory(done = false) {
  const x = current()
  if (!x || !hasPlayed) return
  const value = done || movie.ended ? 0 : movie.currentTime
  lastSave = Date.now()
  x.position = value
  x.last = lastSave
  call('edit', { ids: [x.id], kind: 'played', value }).catch(() => {})
}
function stopReverse() {
  clearInterval(reverseTimer)
  reverseSpeed = 0
}
function pause() {
  stopReverse()
  movie.pause()
  controls()
}
function unloadMovie() {
  if (movie.src.startsWith('reel://proxy/')) call('releaseProxy').catch(() => {})
  stopPeek()
  waveSeq++
  if (showWave) call('waveform', null).catch(() => {})
  clearTimeout(clickTimer)
  viewport.reset()
  dragging = wasPlaying = false
  updateHistory()
  hasPlayed = false
  pause()
  if (frameHandle) movie.cancelVideoFrameCallback(frameHandle)
  movie.removeAttribute('src')
  movie.loop = false
  movie.load()
}
function leavePlayer() {
  if (mode !== 'player') return
  document.body.classList.remove('queueFind')
  toggleClean(false)
  resetQueueState()
  unloadMovie()
  showSide = previousPanes.side
  showInfo = previousPanes.info
  playerId = ''
  playerQueue = []
  queueSource = ''
  queueSearch = ''
}
function back() {
  if (isFull) call('fullscreen')
  restoreView(returnMode, true)
}
function screenError(msg, id = playerId, allowProxy = false) {
  const x = byId.get(id),
    offline = !!x?.offline
  pause()
  $('error').hidden = false
  $('error').innerHTML =
    icon(offline ? 'CloudOff' : 'FileWarning', 34) +
    '<h2>' +
    esc(offline ? tr('素材已离线') : tr('视频无法播放')) +
    '</h2>' +
    '<p>' +
    esc(msg) +
    '</p>' +
    (allowProxy && !offline && document.body.classList.contains('mac')
      ? textBtn('proxy', 'Film', tr('生成本地播放代理'), 'primary', id) +
        ('<small>' + tr('macOS 会生成兼容副本，占用额外磁盘空间。原文件将保留。') + '</small>')
      : '') +
    '<div class="line">' +
    textBtn('retry', 'RefreshCw', tr('重新扫描并重试'), offline ? 'primary' : 'solid', id) +
    (offline
      ? textBtn('back', 'Library', tr('返回'), 'solid')
      : textBtn('nativePlay', 'MonitorPlay', tr('macOS 原生播放'), 'solid', id) +
        textBtn('external', 'ExternalLink', tr('系统播放器'), 'solid', id) +
        textBtn('reveal', 'FolderOpen', tr('在 Finder 中显示'), 'solid', id)) +
    '</div>'
  controls()
  paint()
  inspector()
}
async function retry(id) {
  const button = $('error').querySelector('[data-act=retry]')
  if (button) button.disabled = true
  try {
    await call('scan')
    if (mode !== 'player' || !current() || id !== playerId) return
    if (!byId.has(id) || byId.get(id).offline) {
      toast(tr('仍无法访问这条素材，请检查磁盘连接和读取权限'))
      return
    }
    play(id)
  } finally {
    if (button) button.disabled = false
  }
}
function play(id, queue = null, sourceList = '') {
  const x = byId.get(id)
  if (!x) {
    toast(tr('请先选择可用的视频'))
    return
  }
  if (mode !== 'player') {
    saveView()
    previousPanes = { side: showSide, info: showInfo }
    showSide = localStorage.playerSide !== 'false'
    showInfo = localStorage.playerInfo !== 'false'
    returnMode = mode
    const source = mode === 'duplicates' ? displayedRows : filtered
    if (
      !queue &&
      mode === 'library' &&
      getShelf()?.kind === 'list' &&
      !(chosen.size >= 2 && chosen.has(id))
    )
      sourceList = filter.shelf
    queue ??= chosen.size >= 2 && chosen.has(id) ? [...chosen] : source.map((item) => item.id)
  }
  if (queue) {
    resetQueueState()
    queueSource = sourceList
    playerQueue = queue.includes(id) ? queue : [id, ...queue]
    queueSearch = ''
  }
  unloadMovie()
  playerId = active = id
  mode = 'player'
  lastSave = 0
  $('error').hidden = true
  $('hud').hidden = true
  render(false, true)
  deck()
  if (x.offline) {
    screenError(tr('请连接原磁盘，然后重新扫描。标签和播放记录会保留。'))
    return
  }
  movie.playbackRate = 1
  movie.src = mediaURL(x)
}
function deck() {
  $('deck').innerHTML = transport()
  drawAudio()
  const timeline = $('timeline')
  const point = (e) => {
    const r = timeline.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  }
  timeline.onpointerdown = (e) => {
    if (!available() || e.button !== 0 || !e.isPrimary) return
    stopPeek()
    wasPlaying = playing()
    pause()
    dragging = true
    timeline.setPointerCapture(e.pointerId)
    seek(point(e) * mediaLength())
  }
  timeline.onpointermove = (e) => {
    if (!available()) return
    const p = point(e)
    $('scrub').hidden = false
    $('scrub').style.left = 'clamp(82px,' + p * 100 + '%,calc(100% - 82px))'
    peek(p)
    const t = p * mediaLength()
    $('scrub').textContent = duration(t) + (current().meta?.fps ? ' · ' + frameIndex(t) + ' f' : '')
    if (dragging) seek(p * mediaLength())
  }
  timeline.onpointerup = (e) => {
    if (dragging && timeline.hasPointerCapture(e.pointerId)) seek(point(e) * mediaLength())
  }
  timeline.onlostpointercapture = () => {
    dragging = false
    if (wasPlaying && available()) resume()
    wasPlaying = false
    stopPeek()
    $('scrub').hidden = true
  }
  timeline.onpointerleave = () => {
    stopPeek()
    $('scrub').hidden = true
  }
  controls()
  paint()
}
function controls() {
  if (!$('deck').firstChild) return
  const get = (k) => $('deck').querySelector('[data-act="' + k + '"]')
  get('toggle').innerHTML = icon(playing() ? 'Pause' : 'Play')
  get('full').innerHTML = icon(isFull ? 'Minimize' : 'Maximize')
  get('full').title = isFull ? tr('退出全屏  F') : tr('全屏  F')
  get('full').setAttribute('aria-label', get('full').title)
  updatePlayingLabel()
  get('mute').innerHTML = icon(movie.muted || !movie.volume ? 'VolumeX' : 'Volume2')
  get('loop').classList.toggle('lit', movie.loop)
  get('loop').setAttribute('aria-pressed', String(movie.loop))
  const rates = $('speed')
  const old = rates.querySelector('[data-dynamic]')
  old?.remove()
  const speed = reverseSpeed ? -reverseSpeed : movie.playbackRate
  if (![...rates.options].some((o) => Number(o.value) === speed)) {
    const dynamic = new Option(speed + '×', speed)
    dynamic.dataset.dynamic = 'true'
    rates.add(dynamic)
  }
  rates.value = speed
  const q = searchedQueue(),
    i = q.findIndex((x) => x.id === playerId)
  get('prev').disabled = !q.length || (!repeatQueue && i <= 0)
  get('next').disabled = !q.length || (!repeatQueue && i === q.length - 1)
  updateAvailability()
  $('volume').value = movie.muted ? 0 : movie.volume
}
function frameCount() {
  return current()?.meta?.frames || Math.max(1, Math.round(mediaLength() * fps()))
}
function frameIndex(seconds) {
  return Math.min(frameCount() - 1, Math.floor(seconds * fps() + 0.001))
}
function paint() {
  if (!current() || !$('tc')) return
  if (!available()) {
    $('tc').textContent = $('end').textContent = '--:--'
    $('frameRate').textContent = $('framePosition').textContent = '—'
    $('ruler').replaceChildren()
    $('timeline').removeAttribute('aria-valuenow')
    $('timeline').removeAttribute('aria-valuetext')
    return
  }
  const d = mediaLength() || 1,
    t = movie.currentTime
  const elapsed = duration(t, d >= 3600),
    length = duration(d)
  if ($('tc').textContent !== elapsed || $('end').textContent !== length) {
    $('tc').textContent = elapsed
    $('end').textContent = length
    $('timeline').setAttribute('aria-valuetext', elapsed + ' / ' + length)
  }
  const total = frameCount()
  const pos = current().meta?.fps
    ? String(frameIndex(t)).padStart(String(total).length, '0') + ' / ' + total
    : duration(t, true)
  if ($('framePosition').textContent !== pos) $('framePosition').textContent = pos
  $('progress').style.width = $('needle').style.left = (t / d) * 100 + '%'
  $('timeline').setAttribute('aria-valuenow', Math.round((t / d) * 100))
  if (movie.buffered.length)
    $('buffer').style.width = (movie.buffered.end(movie.buffered.length - 1) / d) * 100 + '%'
}
function seek(t) {
  if (!available() || !Number.isFinite(t)) return
  movie.currentTime = Math.max(0, Math.min(t, mediaLength()))
  paint()
}
function step(dir) {
  pause()
  seek((Math.floor(movie.currentTime * fps() + 0.001) + dir + 0.02) / fps())
}
function rate(speed) {
  stopReverse()
  if (speed < 0) return
  movie.playbackRate = speed
  controls()
}
function resume() {
  stopReverse()
  if (!movie.getAttribute('src') || movie.error || !$('error').hidden) return
  movie.play().catch((e) => {
    if (e.name !== 'AbortError') hud(tr('请按空格播放'))
  })
}
function shuttle(dir) {
  if (!available()) return
  if (dir > 0) {
    rate(!movie.paused ? Math.min(movie.playbackRate * 2, 8) : 1)
    resume()
    hud(movie.playbackRate + '×')
  } else {
    const next = reverseSpeed ? Math.min(8, reverseSpeed * 2) : 1
    pause()
    reverseSpeed = next
    hud('−' + next + '×')
    controls()
    let last = performance.now()
    reverseTimer = setInterval(() => {
      const now = performance.now(),
        t = movie.currentTime - (next * (now - last)) / 1000
      last = now
      if (t <= 0) {
        if (movie.loop) seek(Math.max(0, mediaLength() - 1 / fps()))
        else {
          seek(0)
          pause()
        }
      } else seek(t)
    }, 45)
  }
}
function skip(dir) {
  advanceQueue(dir)
}
function frame() {
  if (movie.paused || !current()) return
  paint()
  frameHandle = movie.requestVideoFrameCallback(frame)
}
movie.onloadedmetadata = () => {
  if (!current() || !available()) return
  controls()
  drawRuler()
  if (movie.src.startsWith('reel://proxy/')) hud(tr('本地播放代理'))
  if (current().position > 0 && current().position < mediaLength() - 0.3) seek(current().position)
  paint()
  resume()
}
movie.onplay = () => {
  hasPlayed = true
  if (frameHandle) movie.cancelVideoFrameCallback(frameHandle)
  controls()
  frameHandle = movie.requestVideoFrameCallback(frame)
}
movie.onpause = () => {
  if (!movie.paused) return
  controls()
  if (hasPlayed) updateHistory()
}
movie.onended = () => {
  if (!movie.ended || !current()) return
  updateHistory(true)
  updatePlayingLabel()
  if (!continuous || movie.loop || $('modal').open || !available()) return
  advanceQueue(1, true)
}
movie.ontimeupdate = () => {
  paint()
  if (!movie.paused && Date.now() - lastSave > 4000) updateHistory()
}
movie.onerror = () => {
  if (movie.error && movie.getAttribute('src'))
    screenError(
      current()?.meta?.invalid
        ? tr('未能读取视频轨道。请检查文件是否完整，或尝试系统播放器。')
        : tr('当前编码可能不受支持，或原文件已更改。'),
      playerId,
      !movie.src.startsWith('reel://proxy/')
    )
}
let clickTimer
$('screen').onclick = (e) => {
  if (e.target.closest('#error') || !available() || viewport.panning()) return
  clearTimeout(clickTimer)
  if (e.detail < 2) clickTimer = setTimeout(() => action('toggle').catch(report), 210)
}
$('screen').ondblclick = (e) => {
  clearTimeout(clickTimer)
  if (!e.target.closest('#error') && available()) action('full').catch(report)
}
window.addEventListener('beforeunload', () => updateHistory())
