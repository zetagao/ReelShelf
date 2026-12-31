'use strict'
const { BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
module.exports = async ({ api, dir, root, wc, js, until, check, click, snap, out, wait, dialog }) => {
  const arrange = path.join(root, 'Scene')
  fs.mkdirSync(arrange)
  const one = path.join(arrange, 'S09B_抬眼_原速.mov')
  const two = path.join(arrange, 'S09B_抬眼_调色.mov')
  fs.copyFileSync(path.join(root, 'test.mov'), one)
  fs.copyFileSync(one, two)
  const noise = path.join(root, 'Field Recording.mp4')
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=640x360:r=24:d=5',
    '-f',
    'lavfi',
    '-i',
    'anoisesrc=d=5:c=pink:a=0.08',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    noise
  ])
  dialog.showOpenDialog = async () => ({ filePaths: [root] })
  dialog.showMessageBox = async () => ({ response: 1 })
  await api.add('add')
  await until('db.items.length===5&&!remaining&&!thumbBusy')
  await click('selectAll')
  await click('collect')
  await click('newFor', 'set')
  await js("$('shelfName').value='外景素材'")
  await click('shelfSave')
  await check("getShelf().name==='外景素材'&&filtered.length===5")
  const setId = await js('filter.shelf')
  const sorted = await js('filtered.map(x=>x.id)')
  await js(`(async()=>{
 const transfer=new DataTransfer()
 const cards=document.querySelectorAll('article')
 const drag=(node,type)=>node.dispatchEvent(new DragEvent(type,{dataTransfer:transfer,bubbles:true,cancelable:true}))
 drag(cards[3],'dragstart');drag(cards[0],'dragover');drag(cards[0],'drop')
 })()`)
  await until('filtered[0].id===' + JSON.stringify(sorted[3]))
  await check('getShelf().ids.length===5')
  const drag = wc.startDrag
  let payload
  wc.startDrag = (p) => {
    payload = p
  }
  await js(
    "document.querySelector('.card .thumb').dispatchEvent(new DragEvent('dragstart',{dataTransfer:new DataTransfer(),bubbles:true,cancelable:true}))"
  )
  await wait(200)
  wc.startDrag = drag
  assert.ok(
    payload?.files.length === 1 && !payload.icon.isEmpty(),
    'native drag payload includes icon and path'
  )
  await click('suggestVersions')
  await check('groupSuggestions.length===1&&groupSuggestions[0].ids.length===2')
  await click('acceptVersion', '0')
  await click('shelfSave')
  await check("getShelf().kind==='version'&&filtered.length===2")
  await js("contextAction({op:'cover',ids:[filtered[1].id],shelf:filter.shelf})")
  await check('getShelf().cover===filtered[0].id')
  await click('scope', 'all')
  await click('stackVersions')
  await check("filtered.length===4&&document.querySelector('.stackBadge').textContent.includes('2 版')")
  await snap('stack')
  await click('stackVersions')
  await click('shelf', setId)
  await until('!thumbBusy')
  await snap('collections')
  console.log('PASS collections, version suggestions, primary version and drag payload')
  await click('strip', sorted[0])
  await until("document.querySelectorAll('#stripFrames img').length===8")
  await snap('strip')
  for (const n of [4, 12]) {
    await click('stripCount', String(n))
    await check("document.querySelectorAll('#stripFrames img').length===" + n)
  }
  await click('stripPoster', '2')
  await check('byId.get(' + JSON.stringify(sorted[0]) + ').poster>0')
  await js("play(filtered.find(x=>x.name.startsWith('Field')).id)")
  await until('movie.currentTime>.1')
  await click('toggle')
  await js("document.querySelector('[popovertarget=queueMenu]').click()")
  await check(
    "(()=>{const r=$('queueMenu').getBoundingClientRect();return r.width>100&&r.left>=0&&r.top>=0&&r.bottom<innerHeight})()"
  )
  await snap('queue-menu')
  await js("$('queueMenu').hidePopover()")
  await click('wave')
  await until("!$('waveform').hidden")
  await check("Array.from($('waveform').getContext('2d').getImageData(0,0,1200,46).data).some(x=>x)")
  await js(
    "document.getElementById('timeline').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:620}))"
  )
  await until("!$('framePeek').hidden")
  await snap('wave')
  await js(`(()=>{const rows=document.querySelectorAll('.qrow');const transfer=new DataTransfer();window.firstDragged=rows[2].dataset.key
 for(const [el,type] of [[rows[2],'dragstart'],[rows[0],'dragover'],[rows[0],'drop']])el.dispatchEvent(new DragEvent(type,{dataTransfer:transfer,bubbles:true,cancelable:true}))
 })()`)
  await check('playerQueue[0]===firstDragged')
  await click('compact')
  await check("document.querySelector('.qrow').offsetHeight===42")
  await click('repeatQueue')
  await check('repeatQueue&&continuous')
  await click('shuffle')
  await check('playerQueue[0]===playerId&&new Set(playerQueue).size===5')
  await js('queueNext(playerQueue[4]);removeQueue(playerQueue[4])')
  await check('playerQueue.length===4')
  await click('saveQueue')
  await js("$('shelfName').value='精选片段'")
  await click('shelfSave')
  await check("db.shelves.find(x=>x.kind==='list').ids.join()===playerQueue.join()")
  await js(
    'byId.get(playerQueue[1]).offline=true;window.expectedId=playerQueue[2];movie.currentTime=movie.duration-0.2;resume()'
  )
  await until('playerId===window.expectedId&&movie.currentTime>.05')
  await js('byId.get(playerQueue[1]).offline=false;pause()')
  await click('focusMode')
  await check("focusMode&&$('side').offsetWidth===0")
  await click('focusMode')
  await click('back')
  console.log('PASS frame strips, poster, waveform, timeline, queue save, offline skip, clean mode')
  await click('scope', 'all')
  const analysis = api.analyzeScope(arrange)
  assert.equal(api.pauseWork(), true)
  await wait(200)
  assert.equal((await api.info()).paused, true)
  api.pauseWork()
  const result = await analysis
  assert.equal(result.failed, 0)
  await until('db.items.filter(x=>x.vision).length===2')
  const scene = await js('db.items.find(x=>x.vision).vision')
  assert.equal(scene.frames, 4)
  assert.ok(scene.tags.length || scene.labels.length || scene.text)
  await click('visualQuery')
  await js(
    "$('sceneText').value=" +
      JSON.stringify(scene.tags[0] || scene.labels[0] || scene.text.split(' ')[0])
  )
  await click('findScene')
  await check('filtered.length===2&&filtered.every(x=>x.vision)')
  await snap('vision')
  await click('scope', 'all')
  console.log('PASS local Vision, OCR, pause, resume and semantic search')
  await click('preferences')
  await wait(800)
  const prefs = BrowserWindow.getAllWindows().find(
    (p) => p.webContents !== wc && p.webContents.getURL().endsWith('preferences.html')
  )
  assert.ok(prefs)
  const pe = (s) => prefs.webContents.executeJavaScript(s, true)
  for (const key of ['locations', 'vision', 'history', 'backup', 'cache']) {
    await pe("document.querySelector('[data-section=" + key + "]').click()")
    await wait(320)
    assert.ok(
      await pe(
        "Array.from(document.querySelectorAll('#sections button')).every(b=>b.getBoundingClientRect().right<=$('panel').getBoundingClientRect().left)&&!!document.querySelector('#panel .prefsRow,#panel p')&&$('panel').scrollWidth<=$('panel').clientWidth+2"
      )
    )
    fs.writeFileSync(path.join(out, key + '-panel.png'), (await prefs.webContents.capturePage()).toPNG())
  }
  prefs.close()
  await api.cacheLimit(5)
  const info = await api.info()
  assert.equal(info.limit, 5)
  assert.ok(info.cache.waves > 0)
  const backup = await api.backup()
  const exported = path.join(dir, 'export.json')
  dialog.showSaveDialog = async () => ({ filePath: exported })
  await api.exportBackup()
  assert.ok(fs.existsSync(exported))
  await api.editShelf({ op: 'delete', id: setId })
  assert.ok(!api.initial().db.shelves.some((g) => g.id === setId))
  await api.restoreBackup(backup)
  await until('db.shelves.length===3&&!remaining')
  const clip = api.initial().db.items.find((x) => x.path === one)
  const plan = await api.preview({ ids: [clip.id], op: 'rename', prefix: 'Renamed', numbered: false })
  await api.apply(plan.token)
  const journal = (await api.info()).journal[0]
  const changed = path.join(arrange, 'Renamed.mov')
  assert.ok(fs.existsSync(changed))
  assert.ok(
    api
      .initial()
      .db.shelves.find((g) => g.id === setId)
      .ids.includes(require('../app/library.cjs').keyOf(changed))
  )
  fs.writeFileSync(one, 'conflict', { flag: 'wx' })
  await assert.rejects(api.undoOperation(journal.id), /目标已存在/)
  assert.equal(fs.readFileSync(one, 'utf8'), 'conflict')
  fs.unlinkSync(one)
  await api.undoOperation(journal.id)
  assert.ok(fs.existsSync(one) && !fs.existsSync(changed))
  const target = path.join(dir, 'temporary destination')
  fs.mkdirSync(target)
  dialog.showOpenDialog = async () => ({ filePaths: [target] })
  const pair = api.initial().db.items.filter((x) => x.folder === arrange)
  const move = await api.preview({ op: 'move', ids: pair.map((x) => x.id) })
  await api.apply(move.token)
  assert.equal(fs.readdirSync(target).length, 2)
  await api.undoOperation((await api.info()).journal[0].id)
  assert.ok(fs.existsSync(one) && fs.existsSync(two) && !fs.readdirSync(target).length)
  await api.remove(target)
  await api.scan()
  const linked = path.join(dir, 'Renamed Library')
  fs.renameSync(root, linked)
  await api.scan()
  assert.ok(api.initial().db.offline.includes(root))
  dialog.showOpenDialog = async () => ({ filePaths: [linked] })
  await api.relink(root)
  await until('db.items.length===5 && db.items.every(x=>!x.offline)')
  assert.ok(api.initial().db.items.every((x) => x.path.startsWith(linked + '/')))
  assert.ok(
    api
      .initial()
      .db.shelves.every((g) => g.ids.every((id) => api.initial().db.items.some((x) => x.id === id)))
  )
  console.log('PASS settings window, cache, backup, restore, undo, relink and reference integrity')
}
