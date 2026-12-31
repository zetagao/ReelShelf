const assert = require('node:assert/strict')
module.exports = async function openLocations(click, until) {
  await click('#global [data-act=preferences]')
  const { BrowserWindow } = require('electron')
  let opened = false
  for (let n = 0; n < 80 && !opened; n++) {
    await new Promise((r) => setTimeout(r, 60))
    const prefs = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith('preferences.html')
    )
    if (!prefs || prefs.webContents.isLoading()) continue
    opened = await prefs.webContents.executeJavaScript(
      `!!document.querySelector('[data-op=openLocationsSettings]')`
    )
    if (opened)
      await prefs.webContents.executeJavaScript(
        `document.querySelector('[data-op=openLocationsSettings]').click()`
      )
  }
  assert.ok(opened, 'A separate settings window provides the location manager')
  await until("!!document.querySelector('#modal [data-act=remove]')")
  BrowserWindow.getAllWindows()
    .find((w) => w.webContents.getURL().endsWith('index.html'))
    ?.focus()
}
