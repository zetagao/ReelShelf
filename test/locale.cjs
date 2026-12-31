'use strict'
const { BrowserWindow, Menu } = require('electron')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
module.exports = async ({
  app,
  win,
  wc,
  js,
  click,
  key,
  expect,
  until,
  snap,
  tab,
  wait,
  api,
  dialog,
  root,
  out
}) => {
  const file = path.join(app.getPath('userData'), 'language.json')
  const fits =
    "['bar','side','content','inspector','bulk','status'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)"
  const noHan = '!/[一-龥]/.test(document.body.innerText)'
  await expect('initial language', "document.documentElement.lang==='zh-CN'")
  await click('#global [data-act=preferences]')
  const p = BrowserWindow.getAllWindows().find((w) => w !== win)
  p.setSize(720, 480)
  const prefs = (s) => p.webContents.executeJavaScript(s)
  const change = async (lang) => {
    await prefs(
      "var pick=document.getElementById('language'); pick.value='" +
        lang +
        "';pick.dispatchEvent(new Event('change',{bubbles:true}))"
    )
    await until("document.documentElement.lang==='" + lang + "'")
    assert.equal(JSON.parse(fs.readFileSync(file)), lang)
  }
  for (let i = 0; i < 80; i++) {
    if (!p.webContents.isLoading() && (await prefs("!!document.getElementById('language')"))) break
    await wait(80)
  }
  await change('en')
  assert.equal(Menu.getApplicationMenu().items[1].label, 'File')
  for (const page of ['locations', 'cache', 'vision', 'history', 'backup']) {
    await prefs("document.querySelector('[data-section=" + page + "]').click()")
    await wait(200)
    assert.equal(
      await prefs(
        "document.title==='ReelShelf Settings' && $('language').value==='en' && $('panel').scrollWidth<=$('panel').clientWidth+1 && !/[一-龥]/.test($('settingsBody').innerText)"
      ),
      true,
      page
    )
    if (page === 'locations')
      fs.writeFileSync(path.join(out, 'en-settings.png'), (await p.webContents.capturePage()).toPNG())
  }
  p.close()
  win.focus()
  win.setSize(1024, 680)
  await wait(300)
  await expect('English onboarding', noHan + '&&' + fits)
  await snap('en-start')
  fs.mkdirSync(root)
  const clip = path.join(root, 'A001.mp4')
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=640x360:r=24:d=12',
    '-c:v',
    'libx264',
    clip
  ])
  for (let i = 1; i < 8; i++) fs.copyFileSync(clip, path.join(root, 'A00' + (i + 1) + '.mp4'))
  dialog.showOpenDialog = async () => ({ filePaths: [root] })
  await click('#content [data-act=add]')
  await until('db.items.length===8&&!remaining&&!thumbBusy')
  await until("$('toast').hidden")
  for (const mode of ['duplicates', 'storage', 'library']) {
    await tab(mode)
    await expect(mode + ' in English', noHan + '&&' + fits)
    await snap('en-' + mode)
  }
  await click('.card .identity')
  await click('.card .identity', 3, ['shift'])
  await expect('English batch toolbar fits', fits + '&&chosen.size===4')
  await snap('en-multi')
  await click('#bulk [data-act=playSelected]')
  await until('movie.currentTime>.05')
  await snap('en-player')
  await expect(
    'English playback with tooltips',
    noHan + "&&!!document.querySelector('[data-act=continuous][title^=Play]')&&" + fits
  )
  const before = await js('({id:playerId,time:movie.currentTime,src:movie.src})')
  api.setLanguage('zh-CN')
  await until("document.documentElement.lang==='zh-CN'")
  await expect(
    'Chinese controls restored',
    "document.querySelector('[data-act=continuous]').innerText.includes('连续播放')"
  )
  await wait(240)
  api.setLanguage('en')
  await until("document.documentElement.lang==='en'")
  await expect(
    'switch keeps playback position and queue',
    '!movie.paused&&playerQueue.length===4&&movie.currentTime>' +
      before.time +
      '&&movie.src===' +
      JSON.stringify(before.src) +
      '&&playerId===' +
      JSON.stringify(before.id)
  )
  await key('Escape')
  await click('#q')
  await wc.insertText('A00')
  await wait(200)
  api.setLanguage('zh-CN')
  await until("document.documentElement.lang==='zh-CN'")
  await expect('switch keeps filter', "filter.q==='A00'&&$('q').value==='A00'")
  api.setLanguage('en')
  await until("document.documentElement.lang==='en'")
  wc.reload()
  await wait(600)
  await until("typeof db !== 'undefined' && !!db && !!document.querySelector('.card')")
  await expect('language survives reload', noHan + "&&tr.language()==='en'")
}
