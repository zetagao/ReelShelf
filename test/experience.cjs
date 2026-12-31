'use strict'
const { BrowserWindow } = require('electron')
const fs = require('node:fs'),
  path = require('node:path')
module.exports = async ({
  win,
  wc,
  js,
  move,
  click,
  key,
  expect,
  until,
  snap,
  tab,
  act,
  wait,
  api,
  dialog,
  root,
  out
}) => {
  const shortcut = process.platform === 'darwin' ? 'meta' : 'control'
  const type = async (s) => {
    await wc.insertText(s)
    await wait(120)
  }
  const shot = async (name) => {
    await move({ x: 60, y: 40 })
    await snap(name)
  }
  // The 7px splitters deliberately straddle the edges of #center.
  const boxes = "['bar','side','content','inspector','bulk','status']"
  const fit = boxes + '.every(id=>$(id).scrollWidth<=$(id).clientWidth+1)'
  win.setSize(1024, 680)
  await wait(300)
  await js("$('side').scrollTop=$('side').scrollHeight")
  await expect(
    'folder search stays in reach',
    "$('folderQuery').getBoundingClientRect().top>=$('side').getBoundingClientRect().top && $('side').scrollTop>0"
  )
  await click('#folderQuery')
  await type('拍摄日 23')
  await key('Return')
  await expect(
    'nested folder stays below sticky search and is in view',
    "filter.folder.endsWith('23')&&filtered.length===1&&document.querySelector('.dir.on').getBoundingClientRect().top>=$('folderQuery').getBoundingClientRect().bottom"
  )
  await click('#q')
  await js("window.preSearchTree=$('navigation')")
  await type('A001')
  await expect('text search preserves the navigation tree', "window.preSearchTree===$('navigation')")
  await shot('empty-search')
  await click('#content [data-act=clearSearch]')
  await expect('clear only the query', "filtered.length===1&&filter.folder.endsWith('23')")
  await type('A001')
  await click('[data-act=searchAll]')
  await expect(
    'search everywhere keeps the term',
    "filter.q==='A001'&&!filter.folder&&filtered.length===2"
  )
  await click('#clearSearch')
  await expect('clearing a global query starts at the first row', "$('content').scrollTop===0")
  await js("$('content').scrollTop=570")
  await wait(140)
  await click('#q')
  await type('A001')
  await click('#clearSearch')
  await expect('clearing restores where browsing stopped', "Math.abs($('content').scrollTop-570)<=1")
  await js("$('content').scrollTop=0")
  await wait(140)
  await click('[data-act=visualQuery]')
  await expect(
    'no text field when no folders have been analyzed',
    "$('modal').open&&!$('sceneText')&&!!document.querySelector('[data-act=visionPrefs]')"
  )
  await shot('vision-start')
  await key('Escape')
  await tab('duplicates')
  await shot('detect')
  await click('#content [data-act=duplicates]')
  await until('!!db.checked&&!task.task')
  await expect('check duplicates from center', 'displayedGroups.length>=3')
  await tab('storage')
  await click('.srow')
  await key('Escape')
  await expect('return to storage from drill down', "mode==='storage'")
  await tab('library')
  await click('.card .identity', 0)
  await click('.card .identity', 3, ['shift'])
  await shot('multi')
  console.log('Overflow at 1024', await js(boxes + '.map(id=>[id,$(id).scrollWidth-$(id).clientWidth])'))
  await expect('narrow multi-select actions fit', fit + '&&chosen.size===4')
  await expect(
    'version suffix is kept visible in a truncated title',
    "Array.from(document.querySelectorAll('.card .nameVersion')).some(el=>el.textContent.includes('_v')&&el.offsetWidth>0&&el.previousElementSibling.scrollWidth>el.previousElementSibling.offsetWidth)"
  )
  await click('#bulk [data-act=collect]')
  await click('[data-act=newFor][data-key=list]')
  await type('长片拍摄素材 · 备选镜头')
  await key('Return')
  await until("getShelf()?.kind==='list'&&!$('modal').open")
  await expect('named list fits with both panes', fit)
  await shot('list-narrow')
  await click('#folderQuery')
  await type('备选镜头')
  await expect(
    'find saved playlist in same sidebar search',
    "!!document.querySelector('.folderMatch[data-act=shelf]')"
  )
  await key('Return')
  await expect('keyboard opens saved playlist', 'getShelf()?.ids.length===4&&!folderQuery')
  await click('[data-act=shelfPlay]')
  await until('movie.currentTime>.08')
  await key('K')
  await key('H')
  await key('F', [shortcut])
  await expect(
    'search leaves hidden controls and focuses queue',
    "!focusMode && document.activeElement===$('q')"
  )
  const token = await js('queueList()[1].name.split("_")[0]')
  await type(token)
  await shot('search')
  await expect(
    'show matching count and way back to video',
    "searchedQueue().length===1 && !!document.querySelector('.queueReturn') && document.querySelector('.paneTitle small').textContent.includes('1 / 4') && movie.paused"
  )
  await click('[popovertarget=queueMenu]')
  await expect(
    'queue scope labels and bounds',
    "!document.querySelector('[data-act=replaceQueue]')&&$('queueMenu').getBoundingClientRect().left>=0&&$('queueMenu').getBoundingClientRect().bottom<=innerHeight"
  )
  await shot('queue-filter')
  await click('[data-act=saveMatches]')
  await expect('only one matching clip will be saved', 'setDraft.ids.length===1')
  await key('Escape')
  await click('.queueReturn')
  await expect(
    'locate without interrupting playback',
    "movie.paused && !queueSearch && !!document.querySelector('.qrow.on')"
  )
  await js('removeQueue(playerQueue[3])')
  await click('[popovertarget=queueMenu]')
  await click('[data-act=replaceQueue]')
  await expect(
    'preview before overwriting',
    "getShelf().ids.length===4 && $('modal').textContent.includes('移除 1 条')"
  )
  await shot('confirm')
  await key('Escape')
  await expect('cancel leaves original intact', 'getShelf().ids.length===4')
  await click('[popovertarget=queueMenu]')
  await click('[data-act=replaceQueue]')
  await click('[data-act=confirmListUpdate]')
  await until("getShelf().ids.length===3&&!$('modal').open")
  await key('Escape')
  await click('[data-act=dropScope]')
  await click('.card .identity', 0, [], 2)
  await until('movie.currentTime>.1')
  await key('K')
  await js("$('side').scrollTop=$('side').scrollHeight")
  await wait(220)
  await js("window.oldQueueTop=$('side').scrollTop;removeQueue(playerQueue.at(-1))")
  await expect(
    'editing the end does not jump to first item',
    "$('side').scrollTop>=window.oldQueueTop-65&&$('side').scrollTop>500"
  )
  await click('#side [data-act=locate]')
  await expect(
    'locate scrolls virtual queue to active clip',
    "$('side').scrollTop===0&&!!document.querySelector('.qrow.on')"
  )
  await click('#side [data-act=side]')
  await key('F', [shortcut])
  await expect('search reopens collapsed queue', "showSide&&document.activeElement===$('q')")
  await key('Escape')
  await shot('player-narrow')
  await key('F')
  await until('isFull')
  await key('F', [shortcut])
  await expect(
    'fullscreen search shows the queue without leaving fullscreen',
    "document.activeElement===$('q')&&$('side').offsetWidth>0&&$('q').offsetWidth>0&&isFull"
  )
  await key('Escape')
  await expect('escape dismisses fullscreen search only', "isFull&&$('side').offsetWidth===0")
  await key('F')
  await until('!isFull')
  await wait(350)
  await click('[popovertarget=viewMenu]')
  await click('#viewMenu [data-act=wave]')
  await expect(
    'missing audio is explained',
    "!$('waveState').hidden&&$('waveState').textContent.includes('没有音轨')"
  )
  await shot('silent')
  await click('[popovertarget=viewMenu]')
  await click('#viewMenu [data-act=wave]')
  await expect('waveform status can be hidden', "$('waveState').hidden&&$('waveform').hidden")
  await key('Escape')
  await click('#q')
  await type('incomplete')
  await until('filtered.length===1')
  await click('#inspector [data-act=strip]')
  await until("!!document.querySelector('#stripHint button')")
  await expect(
    'failed filmstrip offers retry',
    "!!document.querySelector('#stripHint [data-act=strip]') && !document.querySelector('#stripFrames img')"
  )
  await shot('strip-error')
  await key('Escape')
  await click('#clearSearch')
  await click('#global [data-act=preferences]')
  await wait(700)
  const p = BrowserWindow.getAllWindows().find((x) =>
    x.webContents.getURL().endsWith('preferences.html')
  )
  p.setSize(720, 480)
  const pe = (s) => p.webContents.executeJavaScript(s, true)
  for (const tab of ['locations', 'vision', 'cache', 'history', 'backup']) {
    await pe("document.querySelector('[data-section=" + tab + "]').click()")
    await wait(330)
    const ok = await pe(
      "$('panel').scrollWidth<=$('panel').clientWidth+1&&$('panel').innerText.length>1"
    )
    await expect('settings ' + tab + ' at minimum width', String(ok))
    if (tab === 'cache')
      await expect(
        'empty caches cannot be cleared',
        String(
          await pe(
            "document.querySelector('[data-op=clearWaves]').disabled&&document.querySelector('[data-op=clearProxies]').disabled"
          )
        )
      )
    fs.writeFileSync(path.join(out, tab + '-panel.png'), (await p.webContents.capturePage()).toPNG())
  }
  await pe("document.querySelector('[data-section=vision]').click()")
  await wait(360)
  const analysis = api.analyzeScope(root)
  api.pauseWork()
  await wait(440)
  const paused = await pe(
    "!!document.querySelector('#work progress')&&$('work').textContent.includes('已暂停')&&document.querySelector('[data-op=analyzeScope]').disabled"
  )
  await expect('paused analysis keeps progress visible and prevents duplicate runs', String(paused))
  fs.writeFileSync(path.join(out, 'analysis-paused.png'), (await p.webContents.capturePage()).toPNG())
  api.cancel()
  await analysis
  await wait(450)
  await expect(
    'cancel re-enables analysis',
    String(await pe("!document.querySelector('[data-op=analyzeScope]').disabled"))
  )
  p.close()
}
