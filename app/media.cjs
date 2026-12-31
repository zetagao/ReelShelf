const { createReadStream } = require('node:fs')
const { Readable } = require('node:stream')
const { live } = require('./library.cjs')
const types = {
  MOV: 'video/quicktime',
  MP4: 'video/mp4',
  M4V: 'video/mp4',
  WEBM: 'video/webm',
  MKV: 'video/x-matroska',
  AVI: 'video/x-msvideo',
  OGV: 'video/ogg'
}
async function stream(item, request) {
  if (!item || item.offline) return new Response(null, { status: 404 })
  try {
    await live(item)
  } catch {
    return new Response(null, { status: 410 })
  }
  let start = 0,
    end = item.size - 1
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': types[item.ext] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store'
  }
  const range = request.headers.get('Range')
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (m) {
      if (m[1]) {
        start = Number(m[1])
        if (m[2]) end = Math.min(end, Number(m[2]))
      } else start = Math.max(0, item.size - Number(m[2]))
    }
    if (!m || end < start || start >= item.size)
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + item.size } })
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + item.size
  }
  headers['Content-Length'] = String(item.size ? end - start + 1 : 0)
  let body = null
  if (item.size && request.method !== 'HEAD') {
    const input = createReadStream(item.path, { start, end, signal: request.signal })
    body = Readable.toWeb(input, { strategy: { highWaterMark: 4 } })
  }
  return new Response(body, { headers, status: range ? 206 : 200 })
}
module.exports = { stream }
