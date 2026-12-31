// Send a real secondary click, capturing the native popup and Finder boundary
// so the desktop test never leaves a Finder window open on a temporary file.
const { Menu, shell } = require('electron')
const assert = require('node:assert/strict')

module.exports = async function playlistMenu(
  { wc, point, move, js, wait, expect },
  selector,
  offline = false
) {
  const popup = Menu.prototype.popup,
    reveal = shell.showItemInFolder
  const before = await js('({playerId, paused:movie.paused, time:movie.currentTime, queueSearch})')
  const target = await js(
    'document.querySelector(' + JSON.stringify(selector) + ').closest(".qrow").dataset.key'
  )
  const path = await js('byId.get(' + JSON.stringify(target) + ').path')
  const calls = []
  let menu
  const waitFor = async (ok) => {
    for (let i = 0; i < 100 && !ok(); i++) await wait(20)
    assert.ok(ok(), 'Missing playlist menu or Finder request')
  }
  try {
    Menu.prototype.popup = function () {
      menu = this
    }
    shell.showItemInFolder = (file) => calls.push(file)
    const p = await point(selector)
    await move(p)
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, ...p, button: 'right', clickCount: 1 })
    await waitFor(() => !!menu)
    const entry = menu.items.find((item) => item.label === '在 Finder 中显示')
    assert.ok(entry)
    assert.equal(entry.enabled, !offline)
    assert.deepEqual(calls, [])
    if (!offline) {
      assert.notEqual(target, before.playerId)
      entry.click()
      await waitFor(() => calls.length > 0)
      assert.deepEqual(calls, [path])
    }
    await expect(
      offline
        ? 'offline playlist item disables Finder'
        : 'Finder targets the right-clicked clip and preserves playback and queue search',
      'playerId===' +
        JSON.stringify(before.playerId) +
        ' && movie.paused===' +
        before.paused +
        ' && queueSearch===' +
        JSON.stringify(before.queueSearch) +
        (before.paused ? ' && Math.abs(movie.currentTime-' + before.time + ')<.01' : '')
    )
  } finally {
    Menu.prototype.popup = popup
    shell.showItemInFolder = reveal
  }
}
