'use strict'
const Playback = (() => {
  function parseTime(input, fps, length) {
    if (
      typeof input !== 'string' ||
      !Number.isFinite(fps) ||
      fps <= 0 ||
      !Number.isFinite(length) ||
      length <= 0
    )
      return null
    const str = input.trim().replaceAll('：', ':')
    let seconds = NaN
    if (/^#\d+$/.test(str)) seconds = (+str.slice(1) - 1) / fps
    if (/^\d+(?:\.\d+)?$/.test(str)) seconds = Number(str)
    if (/^\d+(?::\d{1,3}){1,3}$/.test(str)) {
      const a = str.split(':').map(Number),
        nominal = Math.max(1, Math.round(fps))
      const frames = a.length === 4 ? a.pop() : null
      if (frames >= nominal || a.slice(1).some((v) => v > 59)) return null
      const t = a.reduce((s, x) => s * 60 + x, 0)
      seconds = frames === null ? t : (t * nominal + frames) / fps
    }
    if (!Number.isFinite(seconds) || seconds < 0 || seconds >= length) return null
    return seconds
  }
  // Bound the number of DOM nodes by the width of the ruler, even on long clips.
  function ruler(units, width, frames) {
    if (![units, width].every((n) => Number.isFinite(n) && n > 0)) return []
    const minSpace = frames
      ? Math.max(48, Math.ceil(Math.log10(units + 1)) * 6 + 12)
      : units >= 3600
        ? 68
        : 52
    const target = (units * minSpace) / width
    const options = frames
      ? [1, 2, 4, 8, 12, 16, 24, 32, 48, 60, 80, 100, 120, 160, 200, 240, 320, 480]
      : [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]
    const factor = Math.max(1, Math.ceil(target / options.at(-1)))
    const major = options.find((step) => step >= target) || factor * options.at(-1)
    const divisions =
      [10, 8, 6, 5, 4, 3, 2, 1].find((n) => major % n === 0 && (major * width) / units / n >= 6) || 1
    const minor = major / divisions
    const ticks = []
    for (let value = 0; value < units; value += minor) ticks.push([value, value % major === 0])
    return ticks
  }
  return { parseTime, ruler }
})()
if (typeof module !== 'undefined') module.exports = Playback
