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
  const setPane = (key) =>
    js(`$('sideHandle').dispatchEvent(new KeyboardEvent('keydown',{key:'${key}'}))`)
  const mark = "document.querySelector('.brand img').getBoundingClientRect().left"
  await expect('initial language', "document.documentElement.lang==='zh-CN'")
  const markLeft = await js(mark)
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
  const prefsAligned = `(()=>{
    const rect = sel => document.querySelector(sel).getBoundingClientRect()
    const left = rect('#sections button svg').left
    return rect('#sections small').left===left && rect('#language').left===left &&
      Math.abs($('sections').clientWidth-rect('#language').right-left)<1 &&
      rect('#settingsTitle strong').left===rect('#work span').left
  })()`
  assert.ok(await prefs(prefsAligned), 'Chinese settings alignment')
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
    assert.ok(await prefs(prefsAligned), 'English settings alignment on ' + page)
    assert.ok((await prefs("$('work').textContent")).includes(app.getVersion()), 'running version')
    if (page === 'locations')
      fs.writeFileSync(path.join(out, 'en-settings.png'), (await p.webContents.capturePage()).toPNG())
  }
  p.close()
  win.focus()
  win.setSize(1024, 680)
  await wait(300)
  await expect('English onboarding', noHan + '&&' + fits)
  await expect('language and window width preserve the logo inset', mark + '===' + markLeft)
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
  api.editShelf({
    op: 'new',
    name: 'Versions',
    kind: 'version',
    ids: await js('filtered.slice(0,2).map(x=>x.id)')
  })
  await until("!!document.querySelector('[data-key=shelf-version]')")
  await until("$('toast').hidden")
  await setPane('Home')
  await expect(
    'narrow navigation fits the version actions and five-digit counts',
    `(()=>{
      const counts = document.querySelectorAll('[data-act=scope] small')
      const saved = [...counts].map(el=>el.textContent)
      try {
        counts.forEach(el=>el.textContent='12490')
        return ${fits} && [...document.querySelectorAll('[data-act=scope] span, .gtitle')]
          .every(el=>el.scrollWidth<=el.clientWidth+1)
      } finally { counts.forEach((el,i)=>el.textContent=saved[i]) }
    })()`
  )
  await click('[data-act=scope][data-key=recent]')
  await expect(
    'full filter name fits the toolbar',
    `(()=>{
    const label = document.querySelector('#barStart .context span')
    return label.scrollWidth<=label.clientWidth && label.innerText==='Recently Added'
  })()`
  )
  await click('#barStart [data-act=dropScope]')
  await click('#barStart [data-act=list]')
  await expect(
    'list column heading aligns with filenames',
    `(()=>{
    const x = sel=>document.querySelector(sel).getBoundingClientRect().x
    const header = document.querySelector('.listhead [data-key=name]')
    return Math.abs(header.getBoundingClientRect().x+parseFloat(getComputedStyle(header).paddingLeft)-
      x('.listrow .identity b'))<1
  })()`
  )
  await click('#barStart [data-act=grid]')
  await setPane('Enter')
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
  await setPane('Home')
  await expect(
    'playlist counts, autoplay and hours fit the minimum sidebar',
    `(()=>{
    const count = document.querySelector('#side .paneTitle small')
    const oldCount = count.textContent
    const row = document.querySelector('.qrow.on')
    const clip = current()
    const probe = document.createElement('div')
    probe.innerHTML = playlistRow({...clip,fav:true,meta:{...clip.meta,duration:7601}})
    row.after(probe)
    try {
      count.textContent='1212 / 12490'
      const box = sel=>document.querySelector(sel).getBoundingClientRect()
      const title = box('#side .paneTitle'), toggle = box('#side [role=switch] span')
      const time = probe.querySelector('.qstrip')
      return time.textContent.trim()==='02:06:41' && time.scrollWidth<=time.clientWidth &&
        title.left===toggle.left && count.getBoundingClientRect().right<=title.right &&
        title.bottom<=toggle.top && $('side').scrollWidth<=$('side').clientWidth
    } finally { probe.remove(); count.textContent=oldCount }
  })()`
  )
  await setPane('Enter')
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
