const { parentPort } = require('node:worker_threads')
const { open } = require('node:fs/promises')
const factory = require('mediainfo.js').default
let engine
async function probe(path) {
  engine ??= await factory({
    format: 'object',
    locateFile: () => require.resolve('mediainfo.js/MediaInfoModule.wasm')
  })
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const result = await engine.analyzeData(size, async (n, offset) => {
      const buffer = Buffer.alloc(n)
      const { bytesRead } = await file.read(buffer, 0, n, offset)
      return buffer.subarray(0, bytesRead)
    })
    const tracks = result.media?.track || []
    const v = tracks.find((t) => t['@type'] === 'Video'),
      a = tracks.find((t) => t['@type'] === 'Audio')
    if (!v) return { invalid: true }
    const rotated = Math.abs(Number(v.Rotation) || 0) % 180 === 90
    return {
      width: +(rotated ? v.Height : v.Width) || 0,
      height: +(rotated ? v.Width : v.Height) || 0,
      duration: Number(v.Duration || tracks[0].Duration) || 0,
      codec: String(v.Format || ''),
      frames: +v.FrameCount || 0,
      fps: Number(v.FrameRate || v.FrameRate_Original) || 0,
      vfr: v.FrameRate_Mode === 'VFR',
      bitrate: +v.BitRate || +tracks[0].OverallBitRate || 0,
      depth: +v.BitDepth || 0,
      audio: a ? [a.Format, a.Channels ? a.Channels + ' ch' : ''].join(' ') : '',
      color: v.colour_primaries || '',
      captured: v.Encoded_Date || tracks[0].Encoded_Date || ''
    }
  } finally {
    await file.close()
  }
}
if (parentPort)
  parentPort.on('message', async (p) => {
    try {
      parentPort.postMessage(await probe(p))
    } catch {
      parentPort.postMessage({ invalid: true })
    }
  })
module.exports = { probe }
