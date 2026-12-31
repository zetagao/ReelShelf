'use strict'
// The data model keeps every result. Only mount groups and folder rows near
// the viewport, including when one duplicate group spans thousands of clips.
let reportWindow = null
function reportArea(height, draw, offsets) {
  reportWindow = { draw, offsets, from: -1, to: -1 }
  return '<div id="reportArea" style="height:' + height + 'px"></div>'
}
function drawReport() {
  const area = $('reportArea')
  if (!area || !reportWindow || $('content').hidden) return
  const top = $('content').scrollTop - area.offsetTop
  const from = Math.max(0, Math.floor((top - 220) / 128) * 128)
  const to = Math.ceil((top + $('content').clientHeight + 220) / 128) * 128
  if (reportWindow.from === from && reportWindow.to === to) return
  reportWindow.from = from
  reportWindow.to = to
  releaseThumbs(area)
  area.innerHTML = reportWindow.draw(from, to)
  watchThumbs(area)
}
function folderRows(rows, row) {
  if (rows.length <= 150) return rows.map(row).join('')
  const h = 72
  return reportArea(rows.length * h, (from, to) => {
    const first = Math.floor(from / h)
    return (
      '<div style="top:' +
      first * h +
      'px">' +
      rows
        .slice(first, Math.ceil(to / h))
        .map(row)
        .join('') +
      '</div>'
    )
  })
}
function duplicateRows(groups, visual) {
  const header = (g) =>
    '<div class="line">' +
    icon(visual ? 'ScanSearch' : 'Copy', 15) +
    '<strong>' +
    g.length +
    (visual ? tr(' 条候选') : tr(' 个副本')) +
    '</strong><small>' +
    (visual ? tr('人工核实') : bytes(g[0].size) + tr(' / 个')) +
    '</small>' +
    spacer +
    textBtn('playGroup', 'ListVideo', tr('播放本组'), '', g[0].id) +
    '</div>'
  const row = (x) => card(x, true)
  if (displayedRows.length <= 90)
    return groups
      .map((g) => '<div class="duplicate">' + header(g) + g.map(row).join('') + '</div>')
      .join('')
  const rowHeight = 64,
    heading = 41,
    gap = 18,
    positions = new Map()
  let length = 0
  const sections = groups.map((g) => {
    const start = length
    for (let i = 0; i < g.length; i++) positions.set(g[i].id, start + heading + 1 + rowHeight * i)
    length += heading + 2 + g.length * rowHeight + gap
    return { g, start, end: length - gap }
  })
  return reportArea(
    length,
    (from, to) => {
      let lo = 0,
        hi = sections.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (sections[mid].end < from) lo = mid + 1
        else hi = mid
      }
      let html = ''
      for (let i = lo; i < sections.length && sections[i].start <= to; i++) {
        const { g, start, end } = sections[i]
        const first = Math.max(0, Math.floor((from - start - heading - 1) / rowHeight))
        const last = Math.max(first, Math.ceil((to - start - heading - 1) / rowHeight))
        html +=
          '<div class="duplicate" style="top:' +
          start +
          'px;height:' +
          (end - start) +
          'px">' +
          header(g) +
          '<div style="height:' +
          first * rowHeight +
          'px"></div>' +
          g.slice(first, last).map(row).join('') +
          '</div>'
      }
      return html
    },
    positions
  )
}
function revealReportRow(id) {
  const area = $('reportArea'),
    scroller = $('content')
  const offset = reportWindow?.offsets?.get(id)
  if (area && offset !== undefined) {
    const start = area.offsetTop + offset
    if (start < scroller.scrollTop || start + 64 > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = Math.max(0, start - scroller.clientHeight / 2 + 32)
      drawReport()
    }
  }
  scroller.querySelector('article.selected')?.scrollIntoView({ block: 'nearest' })
}
