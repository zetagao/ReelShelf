'use strict'
// Playback preferences and layout are local to the player.
let continuous = localStorage.continuous === 'true',
  timeScale = localStorage.timeScale === 'seconds' ? 'seconds' : 'frames'
function playerHeading() {
  const x = current()
  if (!x) return
  $('playerHeading').innerHTML =
    button('back', 'ArrowLeft', tr('返回  Esc'), '', tr('返回')) +
    popupMenu(
      'clipMenu',
      '<span class="ellipsis">' + esc(x.name) + '</span>',
      x.path,
      '<div class="clipPath">' +
        esc(x.path) +
        '</div>' +
        (x.offline
          ? ''
          : textBtn('reveal', 'FolderOpen', tr('在 Finder 中显示')) +
            textBtn('external', 'ExternalLink', tr('使用默认播放器打开'))) +
        textBtn('openFiles', 'FileVideo', tr('打开其他视频'))
    )
}
function playerToolbar() {
  const x = current()
  const destinations = Object.entries(modes)
    .filter(([key]) => key !== 'player')
    .map(([key, [i, n]]) => textBtn('mode', i, n, '', key))
    .join('')
  $('barStart').innerHTML =
    popupMenu('workspaceMenu', esc(modes[returnMode][1]), tr('切换工作区'), destinations) +
    (!showSide ? button('side', 'PanelLeft', tr('展开播放列表')) : '')
  $('barEnd').innerHTML =
    (movie.src.startsWith('reel://proxy/')
      ? '<span class="proxyTag">' + tr('播放代理') + '</span>'
      : '') +
    (x && !x.offline ? textBtn('reveal', 'FolderOpen', tr('在 Finder 中显示')) : '') +
    textBtn('pip', 'PictureInPicture2', tr('画中画')) +
    (!showInfo ? button('info', 'PanelRight', tr('展开素材信息  ⌘I')) : '')
}
function playlistHeading(list) {
  const searching = !!queueSearch.trim()
  const count = list.length
  const hidden = searching && count && !list.some((x) => x.id === playerId)
  return `<div class="paneHead">
    <div class="paneTitle">${tr('播放列表')} <small title="${searching ? tr('匹配项 / 全部') : tr('全部视频')}">${count}${searching ? ' / ' + playerQueue.length : ''}</small></div>${playlistActions(list)}
    ${button('locate', 'Crosshair', searching ? tr('清除筛选并定位当前视频') : tr('定位正在播放的视频'))}
    ${button('side', 'PanelLeftClose', tr('收起播放列表'))}
    <button role="switch" aria-checked="${continuous}" data-act="continuous" title="${tr('播完后自动播放列表中的下一条')}"><span></span>${tr('连续播放')}</button>
    ${hidden ? textBtn('locate', 'ArrowLeft', tr('当前视频在筛选范围外'), 'queueReturn') : ''}</div>`
}
function playlistRow(x) {
  const selected = playerId === x.id
  const time = duration(x.meta?.duration)
  const status =
    x.offline || x.meta?.invalid ? 'unavailable' : x.fav ? 'saved' : selected ? 'current' : ''
  return `<button draggable="true" class="qrow${selected ? ' on' : ''}" aria-current="${selected}" aria-haspopup="menu" data-act="play" data-key="${esc(x.id)}" title="${esc(x.path)}">
    <span class="qpreview">${thumb(x)}
      <span class="qstrip ${status}${time.length > 5 ? ' hours' : ''}">${selected ? icon('Play', 10) : x.fav ? icon('Heart', 10) : '<i></i>'}${time}${selected && x.fav ? icon('Heart', 9) : ''}</span>
    </span>
    <span class="qtext"><b>${esc(x.name)}</b><small><span>${esc(x.ext)}</span><span>${date(x.mtime)}</span></small></span></button>`
}
function nowPlaying(x) {
  return `<div class="nowPlaying">${thumb(x)}<span id="nowPlaying"></span></div>`
}
function updatePlayingLabel() {
  const label = $('nowPlaying')
  if (!label) return
  label.textContent = current()?.offline
    ? tr('已离线')
    : !$('error').hidden
      ? tr('无法播放')
      : !movie.readyState
        ? tr('载入中')
        : playing()
          ? reverseSpeed
            ? tr('倒放中')
            : tr('正在播放')
          : movie.ended
            ? tr('已播完')
            : tr('已暂停')
}
function transport() {
  const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4, 8]
    .map((n) => `<option value="${n}">${n}×</option>`)
    .join('')
  return `<div id="timeline" tabindex="0" role="slider" aria-label="${tr('播放进度')}">
      <canvas id="waveform" hidden></canvas><span id="waveState" role="status" hidden></span><div id="ruler" aria-hidden="true"></div><img id="framePeek" hidden alt="">
      <div id="track"><div id="buffer"></div><div id="progress"></div></div>
      <div id="needle"></div><span id="scrub" hidden></span>
    </div>
    <div class="transport">
      <div class="deckStart">
        <div class="audioControl">${button('mute', 'Volume2', tr('静音  M'))}
        <div class="level"><input type="range" id="volume" aria-label="${tr('音量')}" title="${tr('音量')}" min="0" max="1" step=".01" value="${movie.volume}"></div></div>
        <button data-act="goto" title="${tr('跳转到指定时间  G')}" class="clockTime"><span id="tc"></span><span>/</span><span id="end"></span></button>
        <div class="magnify">${button('fit', 'Scan', tr('还原画面'))}${button('pan', 'Move', tr('平移画面'))}${button('magnify', 'ZoomIn', tr('放大画面，滚轮可缩放'))}</div>
      </div>
      <div class="controls">
        ${button('prev', 'SkipBack', tr('上一条  ↑'))}
        ${button('stepBack', 'StepBack', tr('上一帧  ←'))}
        ${button('toggle', 'Play', tr('播放 / 暂停  空格'), 'toggle')}
        ${button('step', 'StepForward', tr('下一帧  →'))}
        ${button('next', 'SkipForward', tr('下一条  ↓'))}
        ${button('loop', 'Repeat1', tr('单条循环  R'))}
      </div>
      <div class="deckEnd">
        <select id="speed" aria-label="${tr('播放速度')}" title="${tr('播放速度')}">${speeds}</select>
        ${popupMenu(
          'playMenu',
          icon('Ellipsis'),
          tr('更多播放选项'),
          textBtn('goto', 'Clock', tr('跳转到指定时间')) +
            textBtn('scale', 'Gauge', timeScale === 'frames' ? tr('显示时间刻度') : tr('显示帧刻度')) +
            textBtn('strip', 'Film', tr('胶片条与封面')) +
            textBtn('wave', 'AudioLines', tr('切换音频波形')) +
            textBtn('nativePlay', 'MonitorPlay', tr('macOS 原生播放')) +
            textBtn('focusMode', 'Focus', tr('纯净模式　H')) +
            textBtn('pip', 'PictureInPicture2', tr('画中画')) +
            textBtn('help', 'Keyboard', tr('快捷键'))
        )}
        <button class="frameReadout" data-act="scale" title="${tr('切换帧刻度和时间刻度')}"><span id="frameRate"></span><span id="framePosition"></span></button>
        ${button('full', 'Maximize', tr('全屏  F'))}
      </div>
    </div>`
}

// Only rebuild the scale on resize, source metadata or unit changes.
function drawRuler() {
  if (!$('ruler') || !available()) return
  const width = $('timeline').clientWidth
  if (!width) return
  const d = mediaLength()
  const fpsKnown = current().meta?.fps
  const frames = !!fpsKnown && timeScale === 'frames'
  const units = frames ? d * fps() : d
  const ticks = Playback.ruler(units, width, frames)
  $('ruler').innerHTML = ticks
    .map(([value, major]) => {
      const label = frames ? value : duration(value, d >= 3600)
      const left = value / units
      return `<i style="left:${left * 100}%" class="${major ? 'major' : ''}">${major && (1 - left) * width > String(label).length * 5 + 5 ? label : ''}</i>`
    })
    .join('')
  $('frameRate').textContent = fpsKnown ? +fpsKnown.toFixed(3) + ' FPS' : tr('时间')
  const scale = document.querySelector('#playMenu [data-act=scale]')
  scale.innerHTML = icon('Gauge') + (timeScale === 'frames' ? tr('显示时间刻度') : tr('显示帧刻度'))
  paint()
}
function setTimeScale(value) {
  timeScale = value === 'scale' ? (timeScale === 'frames' ? 'seconds' : 'frames') : value
  localStorage.timeScale = timeScale
  updateViewOptions()
  drawRuler()
}
new ResizeObserver(drawRuler).observe($('deck'))
// Refill the virtual playlist on resize, especially when leaving full screen.
new ResizeObserver(() => {
  if (mode === 'player' && showSide && $('side').offsetWidth) $('side').onscroll?.()
}).observe($('side'))

// Translation is in screen pixels. Constrain the drag to the letterboxed image.
const viewport = (() => {
  let scale = 1,
    x = 0,
    y = 0,
    drag,
    panMode = false
  const screen = $('screen'),
    video = $('movie')
  function apply() {
    const w = screen.clientWidth,
      h = screen.clientHeight
    if (video.videoWidth && video.videoHeight && w && h) {
      const fit = Math.min(w / video.videoWidth, h / video.videoHeight)
      const bound = (pos, max) => Math.sign(pos) * Math.min(Math.abs(pos), Math.max(0, max / 2))
      x = bound(x, video.videoWidth * fit * scale - w)
      y = bound(y, video.videoHeight * fit * scale - h)
    }
    video.style.transform = scale === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')'
    screen.classList.toggle('canPan', panMode)
    const pan = document.querySelector('#deck [data-act=pan]')
    pan?.classList.toggle('lit', panMode)
    pan?.setAttribute('aria-pressed', String(panMode))
  }
  function zoom(next, ox = 0, oy = 0) {
    const value = Math.min(8, Math.max(1, next))
    x = ox - ((ox - x) * value) / scale
    y = oy - ((oy - y) * value) / scale
    scale = value
    panMode = scale > 1
    apply()
    hud(scale === 1 ? tr('适合窗口') : Math.round(scale * 100) + '%')
  }
  function reset() {
    x = y = 0
    scale = 1
    panMode = false
    drag = null
    screen.classList.remove('panning')
    apply()
  }
  screen.addEventListener(
    'wheel',
    (e) => {
      if (!available() || !e.deltaY) return
      e.preventDefault()
      if (scale === 1 && e.deltaY > 0) return
      const r = screen.getBoundingClientRect()
      zoom(
        scale * Math.exp(-e.deltaY * 0.003),
        e.clientX - r.left - r.width / 2,
        e.clientY - r.top - r.height / 2
      )
    },
    { passive: false }
  )
  screen.onpointerdown = (e) => {
    if (!available() || !panMode || e.button !== 0 || !e.isPrimary) return
    drag = { x: e.clientX - x, y: e.clientY - y }
    screen.setPointerCapture(e.pointerId)
    screen.classList.add('panning')
  }
  screen.onpointermove = screen.onpointerup = (e) => {
    if (!drag || !screen.hasPointerCapture(e.pointerId)) return
    x = e.clientX - drag.x
    y = e.clientY - drag.y
    apply()
  }
  screen.onlostpointercapture = () => {
    drag = null
    screen.classList.remove('panning')
  }
  new ResizeObserver(apply).observe(screen)
  return {
    reset,
    zoomIn: () => zoom(scale >= 8 ? 1 : scale * 2),
    pan: () => {
      if (scale === 1) zoom(2)
      else {
        panMode = !panMode
        apply()
      }
    },
    panning: () => panMode
  }
})()
