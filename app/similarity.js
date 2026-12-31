// A visual candidate is always compared with the first member of its group.
// Never use these matches as evidence that two files are byte-identical.
const Similarity = (() => {
  function shortlist(items) {
    const list = items
      .filter((x) => !x.offline && x.meta?.duration > 0)
      .sort((a, b) => a.meta.duration - b.meta.duration)
    return list.filter((x, i) =>
      [list[i - 1], list[i + 1]].some((y) => y && Math.abs(x.meta.duration - y.meta.duration) <= 0.35)
    )
  }
  function close(a, b) {
    if (!a || !b || a.length !== b.length || a.length < 3) return false
    let matched = 0,
      detail = 0
    for (let n = 0; n < a.length; n++) {
      let sum = 0,
        contrast = 0
      const left = a[n],
        right = b[n]
      for (let i = 0; i < left.length; i++) {
        sum += Math.abs(left[i] - right[i])
        if (i >= 3) contrast += Math.abs(left[i] - left[i - 3])
      }
      if (sum / left.length < 10) matched++
      if (contrast / left.length > 5) detail++
    }
    return matched >= 3 && detail >= 2
  }
  function group(samples) {
    const groups = []
    let start = 0
    for (const { x, frames } of samples) {
      while (start < groups.length && x.meta.duration - groups[start].duration > 0.35) start++
      let match
      for (let i = start; i < groups.length; i++)
        if (close(groups[i].frames, frames)) {
          match = groups[i]
          break
        }
      if (match) match.ids.push(x.id)
      else groups.push({ duration: x.meta.duration, frames, ids: [x.id] })
    }
    return groups.filter((g) => g.ids.length > 1).map((g) => g.ids)
  }
  async function sample(x, signal) {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.crossOrigin = 'anonymous'
    const canvas = document.createElement('canvas')
    canvas.width = 12
    canvas.height = 8
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    function wait(event, trigger) {
      return new Promise((resolve, reject) => {
        const fail = () => done(false)
        const timeout = setTimeout(fail, 6500)
        function done(ok) {
          clearTimeout(timeout)
          signal.removeEventListener('abort', fail)
          v[event] = null
          v.onerror = null
          if (ok) resolve()
          else reject(Error(tr('无法抽帧')))
        }
        v[event] = () => done(true)
        v.onerror = fail
        signal.addEventListener('abort', fail, { once: true })
        trigger()
      })
    }
    try {
      await wait('onloadedmetadata', () => {
        v.src = mediaURL(x)
      })
      const frames = []
      for (const t of [0.14, 0.38, 0.64, 0.86]) {
        signal.throwIfAborted()
        await wait('onseeked', () => {
          v.currentTime = t * v.duration
        })
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(v, 0, 0, 12, 8)
        frames.push(ctx.getImageData(0, 0, 12, 8).data.filter((_, i) => i % 4 !== 3))
      }
      return frames
    } finally {
      stopVideo(v)
    }
  }
  return { shortlist, close, group, sample }
})()
if (typeof module !== 'undefined') module.exports = Similarity
