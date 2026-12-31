'use strict'
// Retain explicitly sized panes across workspaces.
// Store preferred sizes. A narrower window temporarily limits them.
const panels = (() => {
  const names = ['side', 'inspector']
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max))
  const preferred = {}
  let drag
  const separator = (id) => $(id + 'Handle')
  const storageKey = (id) => 'paneWidth.' + id
  const defaults = () => ({ side: innerWidth <= 1130 ? 196 : 228, inspector: 226 })
  const min = { side: 169, inspector: 222 }
  const max = { side: 420, inspector: 475 }
  function fit() {
    const initial = defaults()
    const widths = {
      side: clamp(preferred.side || initial.side, min.side, max.side),
      inspector: clamp(preferred.inspector || initial.inspector, min.inspector, max.inspector)
    }
    const visible = { side: showSide, inspector: showInfo }
    const budget = innerWidth - (innerWidth > 1250 ? 688 : 590)
    if (showSide && showInfo && widths.side + widths.inspector > budget) {
      const excess = widths.side + widths.inspector - budget
      const share =
        (widths.side - min.side) / (widths.side + widths.inspector - min.side - min.inspector)
      widths.side -= Math.round(excess * share)
      widths.inspector = budget - widths.side
    }
    for (const id of names) {
      const handle = separator(id),
        other = id === 'side' ? 'inspector' : 'side'
      const limit = Math.min(max[id], budget - (visible[other] ? widths[other] : 0))
      const width = Math.round(clamp(widths[id], min[id], limit))
      $(id).style.width = width + 'px'
      handle.hidden = !visible[id]
      handle.setAttribute('aria-valuemin', min[id])
      handle.setAttribute('aria-valuemax', limit)
      handle.setAttribute('aria-valuenow', width)
      handle.setAttribute('aria-valuetext', width + tr(' 像素'))
    }
  }
  function change(id, width) {
    preferred[id] = Math.round(
      clamp(width, min[id], Number(separator(id).getAttribute('aria-valuemax')))
    )
    fit()
  }
  function reset(id) {
    delete preferred[id]
    localStorage.removeItem(storageKey(id))
    fit()
  }
  function save(id) {
    if (preferred[id]) localStorage.setItem(storageKey(id), preferred[id])
  }
  function setup() {
    for (const id of names) {
      const el = separator(id),
        direction = id === 'side' ? 1 : -1
      preferred[id] = Number(localStorage.getItem(storageKey(id))) || 0
      el.ondblclick = () => reset(id)
      el.onpointerdown = (e) => {
        if (e.button !== 0 || !e.isPrimary) return
        el.setPointerCapture(e.pointerId)
        drag = { id, initial: e.clientX, width: $(id).offsetWidth }
        document.body.classList.add('resizing')
        stopHover()
      }
      // The last pointermove can be coalesced during a resize. Use the release coordinate too.
      el.onpointermove = el.onpointerup = (e) => {
        if (drag?.id !== id) return
        change(id, drag.width + direction * (e.clientX - drag.initial))
      }
      el.onlostpointercapture = () => {
        if (drag?.id !== id) return
        drag = null
        document.body.classList.remove('resizing')
        save(id)
      }
      el.onkeydown = (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Enter') return reset(id)
        const step = e.shiftKey ? 40 : 12
        const value = {
          Home: min[id],
          End: max[id],
          ArrowLeft: $(id).offsetWidth - direction * step,
          ArrowRight: $(id).offsetWidth + direction * step
        }[e.key]
        change(id, value)
        save(id)
      }
    }
    addEventListener('resize', fit)
    fit()
  }
  return { setup, fit }
})()
