'use strict'
const $ = (id) => document.getElementById(id)
const tabs = tr.group({
  locations: ['HardDrive', '磁盘与设备'],
  vision: ['ScanSearch', '本地画面搜索'],
  history: ['History', '操作历史'],
  backup: ['Database', '备份与恢复'],
  cache: ['FolderSync', '本地缓存']
})
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
function fmt(v) {
  const n = v >= 1e9 ? 3 : v >= 1e6 ? 2 : v >= 1000 ? 1 : 0
  return Number((v / 1000 ** n).toFixed(n === 3 ? 2 : 1)) + ' ' + ['B', 'KB', 'MB', 'GB'][n]
}
function languagePicker() {
  return (
    '<label class="languagePicker" for="language"><span>Language / 语言</span><select id="language">' +
    [
      ['zh-CN', '简体中文'],
      ['en', 'English']
    ]
      .map(
        ([code, name]) =>
          '<option value="' +
          code +
          '" ' +
          (tr.language() === code ? 'selected' : '') +
          '>' +
          name +
          '</option>'
      )
      .join('') +
    '</select></label>'
  )
}
const basename = (path) => path.split('/').pop() || tr('Mac 内置磁盘')
const meter = (value, total, label) =>
  '<progress aria-label="' +
  esc(label) +
  '" max="' +
  Math.max(total, 1) +
  '" value="' +
  value +
  '"></progress>'
const date = (n) => new Date(+n).toLocaleString(tr.language(), { hour12: false })
let page = 'locations',
  data,
  task = {},
  paused = false,
  revision = 0,
  updateTimer,
  lastMessage = ''
const button = (op, name, key = '', primary = false, disabled = false) =>
  '<button ' +
  (disabled ? 'disabled ' : '') +
  'data-op="' +
  op +
  '" data-k="' +
  esc(key) +
  '" class="' +
  (primary ? 'primary' : '') +
  '">' +
  esc(name) +
  '</button>'
const row = (name, description, buttons = '', more = '') =>
  '<div class="prefsRow"><div>' +
  esc(name) +
  '<small>' +
  esc(description) +
  '</small></div>' +
  buttons +
  more +
  '</div>'
const line = (...html) => '<div class="prefsButtons">' + html.join('') + '</div>'
function pane() {
  const { roots, drives, excluded, disks, errors, cache, count, files, limit, backups, journal } = data
  if (page === 'locations') {
    const connected = drives.filter((d) => !roots.some((r) => r.path === d.mount))
    return (
      line(
        button('add', tr('添加文件夹'), 'add', true),
        button('refreshDrives', tr('重新检测设备')),
        button('openLocationsSettings', tr('管理扫描位置'))
      ) +
      ('<h3>' + tr('已添加 · ')) +
      count +
      (tr.count(count, ' 条视频') + '</h3>') +
      (roots
        .map((r) =>
          row(
            basename(r.path) +
              ' · ' +
              r.count +
              tr.count(r.count, ' 条视频') +
              (r.offline ? tr(' · 离线') : ''),
            r.path,
            r.offline
              ? button('relink', tr('重新关联'), r.path, true)
              : button('scanBranch', tr('单独扫描'), r.path)
          )
        )
        .join('') || '<p>' + tr('尚未添加目录') + '</p>') +
      (files ? '<p>' + tr('单独添加的视频 · ') + files + (tr.count(files, ' 条') + '</p>') : '') +
      (connected.length
        ? '<h3>' +
          tr('其他外接盘') +
          '</h3>' +
          connected
            .map((d) =>
              row(d.mount, d.usb ? 'USB' : tr('外接盘'), button('scanDrive', tr('扫描整盘'), d.mount))
            )
            .join('')
        : '') +
      ('<h3>' + tr('磁盘空间') + '</h3>') +
      (disks
        .map((d) =>
          row(
            basename(d.mount),
            d.count + tr.count(d.count, ' 条视频 · ') + fmt(d.size),
            '<span class="' +
              (d.available < d.total * 0.1 ? 'lowDisk' : '') +
              ('">' + tr('可用 ')) +
              fmt(d.available) +
              ' / ' +
              fmt(d.total) +
              '</span>',
            meter(d.total - d.available, d.total, tr('已用磁盘空间'))
          )
        )
        .join('') || '<p>' + tr('扫描完成后显示容量。') + '</p>') +
      ('<h3>' + tr('排除目录') + '</h3>') +
      button('exclude', tr('添加排除目录')) +
      excluded.map((p) => row(p, '', button('include', tr('取消排除'), p))).join('') +
      (errors.length
        ? '<h3>' + tr('离线或无法访问的位置') + '</h3>' + errors.map((p) => row(p, '')).join('')
        : '')
    )
  }
  if (page === 'vision')
    return (
      '<p>' +
      tr(
        '选择目录后，在本机识别场景、物体和画面文字。每条视频最多抽取四帧，可能漏掉短暂动作。暂停或取消都会保留已完成的结果。'
      ) +
      '</p><h3>' +
      tr('分析目录') +
      '</h3>' +
      (roots
        .map((r) =>
          row(
            basename(r.path) +
              ' · ' +
              r.vision +
              ' / ' +
              r.count +
              tr(' 条已分析') +
              (r.offline ? tr(' · 离线') : ''),
            r.path,
            (r.offline || r.vision >= r.count
              ? ''
              : button('analyzeScope', r.vision ? tr('补充索引') : tr('开始分析'), r.path, true)) +
              (r.vision ? button('forgetVision', tr('清除索引…'), r.path) : ''),
            meter(r.vision, r.count, basename(r.path) + tr(' 已分析'))
          )
        )
        .join('') || line(button('add', tr('添加文件夹'), 'add', true))) +
      ('<p class="subnote">' +
        tr('分析后，在素材库点「画面搜索」即可按关键词查找。清除画面索引会保留手动标签。') +
        '</p>')
    )
  if (page === 'history')
    return (
      '<p>' +
      tr('保留最近 30 批文件操作。撤销前会核对原位置和文件版本。废纸篓中的视频请在 Finder 中放回。') +
      '</p>' +
      (journal
        .map((j) =>
          row(
            { rename: tr('重命名'), move: tr('移动'), trash: tr('移到废纸篓'), undo: tr('撤销') }[j.op] +
              ' · ' +
              j.count +
              tr.count(j.count, ' 项'),
            date(j.at) + (j.undone ? tr(' · 已撤销') : ''),
            !j.undone && ['rename', 'move'].includes(j.op)
              ? button('undoOperation', tr('撤销…'), j.id)
              : '',
            '<details data-id="' +
              esc(j.id) +
              ('"><summary>' + tr('文件路径')) +
              (j.count > 100 ? tr(' · 前 100 项') : '') +
              '</summary>' +
              j.rows
                .map(
                  (r) =>
                    esc(r.from) + (r.to ? ' → ' + esc(r.to) : '') + (r.restored ? tr(' · 已恢复') : '')
                )
                .join('\n') +
              '</details>'
          )
        )
        .join('') ||
        '<div class="prefsEmpty"><strong>' +
          tr('暂无文件操作记录') +
          '</strong><p>' +
          tr('重命名、移动或移到废纸篓后，可在这里查看涉及的文件。') +
          '</p></div>')
    )
  if (page === 'backup')
    return (
      '<p>' +
      tr(
        '索引备份包含路径、标签、评分、素材集、画面识别结果和播放记录。请另行备份原视频。每天首次保存时自动备份，保留最近五份。恢复前会备份当前索引。'
      ) +
      '</p>' +
      line(
        button('backup', tr('立即备份'), '', true),
        button('exportBackup', tr('导出 JSON')),
        button('restoreBackup', tr('导入备份…'))
      ) +
      ('<h3>' + tr('这台 Mac 上的备份') + '</h3>') +
      (backups
        .map((p) =>
          row(
            date(p.slice(0, 13)),
            p.includes('-auto')
              ? tr('自动备份')
              : p.includes('-restore')
                ? tr('操作前备份')
                : tr('手动备份'),
            button('restoreBackup', tr('恢复…'), p)
          )
        )
        .join('') || '<p>' + tr('暂无备份。可点「立即备份」保存当前索引。') + '</p>')
    )
  return (
    '<div class="cacheHeader"><div>' +
    tr('已用缓存') +
    '<strong>' +
    fmt(cache.total) +
    '</strong></div>' +
    ('<label>' + tr('容量上限　') + '<select id="limit">') +
    [0, 1, 2, 5, 10, 20, 50]
      .map(
        (n) =>
          '<option value="' +
          n +
          '" ' +
          (limit === n ? 'selected' : '') +
          '>' +
          (n ? n + ' GB' : tr('不限制')) +
          '</option>'
      )
      .join('') +
    '</select></label></div>' +
    (limit ? meter(cache.total, limit * 1e9, tr('缓存用量')) : '') +
    [
      ['thumbs', tr('缩略图'), 'clear'],
      ['proxies', tr('播放代理'), 'clearProxies'],
      ['waves', tr('音频波形'), 'clearWaves']
    ]
      .map(([k, n, op]) => row(n, fmt(cache[k]), button(op, tr('清理'), '', false, !cache[k])))
      .join('') +
    ('<p class="subnote">' +
      tr('达到上限后优先清理较早生成的文件。清理不会更改原视频，离线素材需要重新连接才能生成预览。') +
      '</p>')
  )
}
function progress() {
  if (!data) return
  const t = task.task
  const label =
    t === 'vision'
      ? tr('分析画面 · ') + (task.done || 0) + ' / ' + (task.total ?? '…')
      : t === 'scan'
        ? tr('正在扫描 · ') + (task.count || 0) + tr.count(task.count || 0, ' 条视频')
        : t === 'hash'
          ? tr('正在核对文件内容')
          : t === 'proxy'
            ? tr('生成播放代理 · ') + (task.percent || 0) + '%'
            : t
              ? tr('正在处理文件')
              : lastMessage || 'ReelShelf ' + data.version + ' · ' + tr('所有数据保存在本机')
  const work = $('work')
  const controls = ['vision', 'scan'].includes(t)
  // Do not replace a button between mousedown and mouseup as progress events arrive.
  if (!work.querySelector('span') || controls !== !!work.querySelector('button')) {
    work.innerHTML =
      '<span role="status"></span>' +
      (controls ? button('pauseWork', tr('暂停')) + button('cancel', tr('取消')) : '')
  }
  work.classList.remove('error')
  work.querySelector('span').textContent = (paused && t ? tr('已暂停 · ') : '') + label
  if (controls) work.querySelector('[data-op=pauseWork]').textContent = paused ? tr('继续') : tr('暂停')
  const showMeter = t === 'vision' && task.total > 0
  let bar = work.querySelector('progress')
  if (showMeter) {
    if (!bar) {
      work.insertAdjacentHTML('afterbegin', meter(0, task.total, tr('本次分析进度')))
      bar = work.querySelector('progress')
    }
    bar.max = task.total
    bar.value = task.done || 0
  } else bar?.remove()
  for (const el of document.querySelectorAll(
    '#panel [data-op]:not([data-op=refreshDrives],[data-op=openLocationsSettings]),#limit'
  )) {
    if (t && !el.disabled) {
      el.dataset.blocked = 'true'
      el.disabled = true
    } else if (!t && el.dataset.blocked) {
      delete el.dataset.blocked
      el.disabled = false
    }
  }
}
async function call(cmd, value) {
  const r = await desktop.call(cmd, value)
  if (r.error) throw Error(r.error)
  return r.value
}
async function load() {
  const n = ++revision,
    requestedPage = page
  const next = await call('info', requestedPage)
  if (n !== revision || requestedPage !== page) return
  data = next
  paused = data.paused
  task = data.activeTask || { task: data.busy }
  $('sections').innerHTML =
    '<small>' +
    tr('ReelShelf 设置') +
    '</small>' +
    Object.entries(tabs)
      .map(
        ([k, [i, name]]) =>
          '<button data-section="' +
          k +
          '" class="' +
          (page === k ? 'on' : '') +
          '"><svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7">' +
          icons[i] +
          '</svg>' +
          name +
          '</button>'
      )
      .join('') +
    languagePicker()
  $('settingsTitle').innerHTML = '<strong>' + tabs[page][1] + '</strong>' + button('refresh', tr('刷新'))
  const opened = [...$('panel').querySelectorAll('details[open]')].map((el) => el.dataset.id)
  $('panel').innerHTML = pane()
  for (const detail of $('panel').querySelectorAll('details'))
    detail.open = opened.includes(detail.dataset.id)
  progress()
}
function fail(e) {
  $('work').classList.add('error')
  $('work').textContent = e.message
}
async function run(op, k) {
  lastMessage = ''
  $('work').classList.remove('error')
  if (op === 'refresh') return load()
  const payload =
    op === 'scanDrive' ? data.drives.find((d) => d.mount === k) : op === 'cacheLimit' ? +k : k
  const result = await call(op, payload)
  if (op === 'pauseWork') {
    paused = result
    progress()
    return
  }
  if (op === 'backup' || (op === 'exportBackup' && result)) lastMessage = tr('备份已保存')
  if (op === 'restoreBackup' && result) lastMessage = tr('索引已恢复')
  if (op === 'analyzeScope')
    lastMessage =
      (result.done < result.total ? tr('已取消 · ') : '') +
      tr('已分析 ') +
      (result.done - result.failed) +
      tr.count(result.done - result.failed, ' 条，跳过 ') +
      result.failed +
      tr(' 条，剩余 ') +
      (result.total - result.done) +
      tr.count(result.total - result.done, ' 条')
  if (op === 'cacheLimit') lastMessage = +k ? tr('缓存上限已设为 ') + k + ' GB' : tr('已取消缓存上限')
  if (['clear', 'clearWaves', 'clearProxies'].includes(op)) lastMessage = tr('已清理缓存，原视频保留')
  if (op === 'openLocationsSettings') return
  await load()
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.section) {
    page = b.dataset.section
    lastMessage = ''
    $('panel').scrollTop = 0
    load().catch(fail)
    return
  }
  b.disabled = true
  run(b.dataset.op, b.dataset.k)
    .catch(fail)
    .finally(() => {
      b.disabled = false
    })
})
document.addEventListener('change', (e) => {
  if (e.target.id === 'language') {
    const select = e.target
    select.disabled = true
    call('setLanguage', select.value).catch(() => {
      select.value = tr.language()
      select.disabled = false
      fail(Error(tr('更改语言失败')))
    })
    return
  }
  if (e.target.id === 'limit') run('cacheLimit', e.target.value).catch(fail)
})
desktop.onUpdate((type, value) => {
  if (type === 'language') {
    tr.apply(value)
    lastMessage = ''
    load().catch(fail)
    return
  }
  if (type === 'task') {
    task = value
    if (!task.task) paused = false
    progress()
    return
  }
  if (type === 'pause') {
    paused = value
    progress()
    return
  }
  if (type === 'notice') {
    lastMessage = value
    progress()
    return
  }
  if (type === 'section' && Object.hasOwn(tabs, value)) {
    page = value
    lastMessage = ''
    $('panel').scrollTop = 0
  }
  clearTimeout(updateTimer)
  updateTimer = setTimeout(() => load().catch(fail), 120)
})
load().catch(fail)
