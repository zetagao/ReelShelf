// Desktop-level interaction checks. No writes to the input media directory.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const assert = require('node:assert/strict')
const playerUI = require('./player-ui.cjs')
const playlistMenu = require('./playlist-menu.cjs')
const workspaceUI = require('./workspace-ui.cjs')
const { execFileSync } = require('node:child_process')
const command = process.platform === 'darwin' ? 'meta' : 'control'
module.exports = async (win, app, api, dialog) => {
  const wc = win.webContents,
    baseline = process.argv.includes('--baseline')
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rs-journey-')))
  const root = path.join(dir, 'Light & Motion'),
    out = process.env.SNAP_DIR || dir
  const errors = [],
    failures = []
  fs.mkdirSync(out, { recursive: true })
  wc.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message)
    console.log('console:', e.message)
  })
  const js = (s) => wc.executeJavaScript(s, true)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (expr, timeout = 14000) => {
    const start = Date.now()
    while (!(await js(expr))) {
      if (Date.now() - start > timeout) throw Error('timeout ' + expr)
      await wait(80)
    }
  }
  const snap = async (name) => {
    await wait(180)
    fs.writeFileSync(path.join(out, name + '.png'), (await wc.capturePage()).toPNG())
  }
  const point = async (selector, n = 0, rx = 0.5, ry = 0.5) => {
    const p = await js(
      `(()=>{const el=document.querySelectorAll(${JSON.stringify(selector)})[${n}];if(!el)return null;el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:Math.round(r.x+r.width*${rx}),y:Math.round(r.y+r.height*${ry})}:null})()`
    )
    if (!p) throw Error('Missing ' + selector + ' #' + n)
    return p
  }
  const move = async (p) => {
    wc.sendInputEvent({ type: 'mouseMove', ...p })
    await wait(65)
  }
  const drag = async (sel, delta, n = 0) => {
    const p = await point(sel, n)
    await move(p)
    wc.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 })
    for (let i = 1; i <= 6; i++) {
      wc.sendInputEvent({
        type: 'mouseMove',
        ...p,
        x: Math.round(p.x + (i * delta) / 6),
        button: 'left',
        modifiers: ['leftButtonDown']
      })
      await wait(55)
    }
    wc.sendInputEvent({ type: 'mouseUp', x: p.x + delta, y: p.y, button: 'left', clickCount: 1 })
    await wait(175)
  }
  const click = async (sel, n = 0, mods = [], count = 1) => {
    const p = await point(sel, n)
    await move(p)
    for (let i = 1; i <= count; i++)
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, ...p, button: 'left', clickCount: i, modifiers: mods })
    await wait(130)
  }
  const key = async (keyCode, modifiers = []) => {
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode, modifiers })
    await wait(115)
  }
  const expect = async (label, expr) => {
    const ok = await js(expr)
    console.log(ok ? 'PASS' : 'FAIL', label)
    if (!ok) failures.push(label)
  }
  const tab = (key) => click('#tabs [data-key="' + key + '"]')
  const act = (a, n) => click('[data-act="' + a + '"]', n)
  try {
    await until('!!db')
    win.focus()
    await js(
      "movie.addEventListener('error',()=>console.log('Video state',movie.error?.message,movie.currentSrc))"
    )
    if (process.argv.includes('--locale')) {
      await require('./locale.cjs')({
        app,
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
      })
      console.log('Errors:', errors, 'Failures:', failures, 'Screens:', out)
      app.exit(errors.length || failures.length ? 1 : 0)
      return
    }
    fs.mkdirSync(root)
    if (process.env.SAMPLE_DIR)
      fs.cpSync(process.env.SAMPLE_DIR, root, { recursive: true, preserveTimestamps: true })
    else {
      const seed = path.join(dir, 'seed.mp4')
      execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=640x360:r=24:d=12',
        '-c:v',
        'libx264',
        seed
      ])
      for (let i = 1; i <= 16; i++) {
        const clip = path.join(
          root,
          'A' + String(i).padStart(3, '0') + (i === 1 ? '_Summit' : '_Test') + '.mp4'
        )
        fs.copyFileSync(seed, clip)
        if (i !== 1) fs.appendFileSync(clip, String(i))
        fs.utimesSync(clip, 1798650000 - i, 1798650000 - i)
      }
    }
    const paths = fs
      .readdirSync(root, { recursive: true })
      .map((p) => path.join(root, p))
      .filter((p) => /\.(mov|mp4)$/i.test(p))
      .sort()
    assert.ok(paths.length >= 12)
    const original = paths.find((p) => p.includes('A001_'))
    const archive = path.join(root, '动效与剪辑', 'Final Cut')
    fs.mkdirSync(archive, { recursive: true })
    for (let i = 0; i < 3; i++) {
      const src = i === 0 ? original : paths[i + 2],
        dest = path.join(archive, '副本_' + path.basename(src))
      fs.copyFileSync(src, dest)
      fs.utimesSync(dest, 1600000000 - i, 1600000000 - i)
    }
    const invalid = path.join(archive, '损坏 · incomplete.mov')
    fs.writeFileSync(invalid, 'not a movie')
    fs.utimesSync(invalid, 1500000100, 1500000100)
    const portrait = path.join(
      archive,
      'J003_手持竖屏_雪山全景_修色稿_客户复核_' + '最终结果'.repeat(8) + '.mp4'
    )
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-i',
      original,
      '-vf',
      'scale=720:-2,crop=228:404',
      '-t',
      '3',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      portrait
    ])
    fs.utimesSync(portrait, 1500000150, 1500000150)
    await snap('start')
    const experience = process.argv.includes('--ux')
    if (experience) {
      for (let i = 1; i <= 28; i++) {
        const location = path.join(root, '拍摄日 ' + String(i).padStart(2, '0'))
        fs.mkdirSync(location)
        const name =
          'S' + String(i).padStart(2, '0') + '_工位双人_从座位起身到窗边_调色版_v' + i + '.mp4'
        fs.copyFileSync(original, path.join(location, name))
      }
    }
    if (!baseline && !process.argv.includes('--demo') && !experience) {
      const repeat = process.argv.includes('--repeat-open') ? 5 : 1
      for (let n = 0; n < repeat; n++) {
        const singleDir = path.join(dir, 'open-' + n)
        fs.mkdirSync(singleDir)
        await require('./single.cjs')({
          js,
          click,
          until,
          key,
          wc,
          expect,
          api,
          dialog,
          dir: singleDir,
          original,
          snap
        })
      }
      if (repeat > 1) {
        console.log('Repeated open errors:', errors, 'failures:', failures)
        app.exit(errors.length || failures.length ? 1 : 0)
        return
      }
    }
    dialog.showOpenDialog = async () => ({ filePaths: [root] })
    await click('#content [data-act="add"]')
    await until('db.items.length>=16&&!remaining&&!thumbBusy', 35000)
    await move({ x: 30, y: 40 })
    if (!baseline) await until("$('toast').hidden")
    await snap('library')
    if (experience) {
      await require('./experience.cjs')({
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
      })
      console.log('Errors:', errors, 'Failures:', failures, 'Screens:', out)
      app.exit(errors.length || failures.length ? 1 : 0)
      return
    }
    if (process.argv.includes('--demo')) {
      await require('./demo.cjs')({
        win,
        js,
        wait,
        until,
        move,
        click,
        tab,
        act,
        drag,
        key,
        point,
        wc,
        out,
        snap,
        api
      })
      app.exit(errors.length ? 1 : 0)
      return
    }
    if (!baseline) {
      await workspaceUI.inspect({ click, key, wc, expect, until, snap })
      const width = await js("$('side').offsetWidth")
      const inspectorWidth = await js("$('inspector').offsetWidth")
      await click('.card .identity', 3)
      await click('.card .identity', 4, ['shift'])
      const originalSelection = await js('JSON.stringify([...chosen])')
      await drag('#sideHandle', 64)
      await expect(
        'drag left pane updates width and persists preference',
        "$('side').offsetWidth===" +
          (width + 64) +
          "&&Number(localStorage['paneWidth.side'])===" +
          (width + 64)
      )
      await drag('#inspectorHandle', -75)
      await key('4', [command])
      await expect(
        'workspace shortcut holds both widths',
        "mode==='storage'&&$('side').offsetWidth===" +
          (width + 64) +
          "&&$('inspector').offsetWidth===" +
          (inspectorWidth + 75)
      )
      await snap('panels')
      await click('#inspectorHandle', 0, [], 2)
      await click('#sideHandle', 0, [], 2)
      await expect(
        'double-click restores pane sizes',
        "$('side').offsetWidth===" + width + "&&$('inspector').offsetWidth===" + inspectorWidth
      )
      await click('.srow')
      await expect(
        'storage opens exact location',
        "mode==='library'&&!!analysisReturn&&filter.direct&&filtered.every(x=>x.folder===filter.folder)"
      )
      await act('backAnalysis')
      await expect(
        'return to original storage view',
        "mode==='storage'&&!filter.folder&&!analysisReturn&&filtered.length===db.items.length"
      )
      await tab('library')
      await expect(
        'storage drill-down preserves the original library selection',
        'chosen.size===2&&JSON.stringify([...chosen])===' + JSON.stringify(originalSelection)
      )
      await key('Escape')
      await tab('storage')
      await click('#side [data-act=folder]', 1)
      await act('recursive')
      await expect(
        'recursive storage stays inside the selected folder',
        "filtered.length===5&&document.querySelectorAll('.srow').length===2&&[...document.querySelectorAll('.srow')].every(el=>Queries.inFolder(el.dataset.key,filter.folder))"
      )
      await click('.srow')
      await expect(
        'recursive report opens exactly the counted clips',
        "filtered.length===5&&!filter.direct&&filtered.every(x=>x.path.includes('动效与剪辑'))"
      )
      await key('Escape')
      await act('recursive')
      await click('[data-act=scope][data-key=all]')
      await tab('library')
    }
    await click('.card .identity', 1)
    await click('.card .identity', 2, [command])
    await expect('two selected via clicks', 'chosen.size===2')
    await snap('multi')
    if (!baseline) {
      const selectedIds = await js('[...chosen]')
      await act('sort')
      assert.deepEqual(await js('[...chosen]'), selectedIds)
      await act('sort')
      await expect('sort keeps selected order', 'chosen.size===2')
      await click('#bulk [data-act=batchTag]')
      await wc.insertText('试映 A&B <样稿>')
      await key('Return')
      await expect(
        'batch tag and escaping',
        "[...chosen].every(id=>byId.get(id).tags.includes('试映 A&B <样稿>'))&&document.querySelector('#inspector .chips button')?.textContent.includes('<样稿>')"
      )
      await snap('tagged')
      await act('removeBatchTag')
      await expect('batch tag removal', '[...chosen].every(id=>!byId.get(id).tags.length)')
      await click('#bulk [data-act=playSelected]')
      await until('movie.currentTime>.1')
      assert.deepEqual(await js('playerQueue'), selectedIds)
      await expect(
        'play selection starts with the first chosen clip',
        'playerId===playerQueue[0]&&playerQueue.length===2'
      )
      await playerUI.continuous({ js, click, until, expect })
      await key('Down')
      await until('playerId===playerQueue[1]&&movie.currentTime>.05')
      await expect(
        'last chosen clip ends the queue',
        "document.querySelector('#deck [data-act=next]').disabled"
      )
      await key('Escape')
      await expect('multi-selection preserved', 'chosen.size===2')
      await click('#bulk [data-act=rename]')
      await wc.insertText('试映剪辑_')
      await act('planRename')
      await snap('batch')
      await act('reviseRename')
      await expect('revising batch keeps prefix', "$('prefix').value==='试映剪辑_'")
      await key('Escape')
    }
    await act('deselect')
    await click('.card .identity', 5)
    const id = await js('active')
    await tab('storage')
    await expect(
      'storage has no single-file destructive control',
      "!document.querySelector('#inspector [data-act=trash]')"
    )
    if (!baseline) await expect('storage shares pane geometry and search', workspaceUI.frameFits)
    await snap('storage')
    await tab('duplicates')
    await snap('detect')
    await act('duplicates')
    await until('db.groups.length===3&&!task.task')
    await until("!thumbBusy&&$('toast').hidden")
    if (!baseline) await expect('duplicate groups share pane geometry and search', workspaceUI.frameFits)
    await snap('duplicates')
    if (!baseline) {
      const group = await js('displayedGroups[0].map(x=>x.id)')
      await click('.duplicate [data-act=playGroup]')
      await until('movie.currentTime>.05')
      assert.deepEqual(await js('playerQueue'), group)
      await expect(
        'play group uses only the current duplicate group',
        'queueList().length===2&&current().id===playerQueue[0]'
      )
      await key('Escape')
    }
    // Use the same named fixture across builds, even if group ordering differs.
    const pair = await js(
      "Math.max(0,[...document.querySelectorAll('.duplicate')].findIndex(el=>el.textContent.includes('A015_Starfall')))"
    )
    await click('.duplicate .identity', pair * 2)
    await click('.duplicate .identity', pair * 2 + 1, ['shift'])
    await move({ x: 32, y: 31 })
    console.log(
      'Range selected:',
      await js('chosen.size'),
      await js('[...chosen].map(id=>byId.get(id).name)')
    )
    await snap('range')
    await expect('Shift only selects the two visible copies', 'chosen.size===2')
    dialog.showMessageBox = async () => ({ response: 0 })
    await click('#bulk [data-act=trash]')
    await until("$('modal').open")
    await snap('preview')
    if (!baseline) {
      await expect(
        'only visible pair in file preview',
        `(()=>{
          const checked = [...document.querySelectorAll('.duplicate article.checked')].map(el=>byId.get(el.dataset.id).path)
          const paths = [...$('modal').querySelectorAll('.paths>div')].map(el=>el.textContent)
          return checked.length===2 && $('bulk').querySelector('b').textContent==='已选 2 项'
            && $('modal').innerText.includes('警告') && JSON.stringify(paths)===JSON.stringify(checked)
            && JSON.stringify(paths)===JSON.stringify(operationIds().map(id=>byId.get(id).path))
        })()`
      )
    }
    await key('Escape')
    if (process.argv.includes('--selection-only')) {
      console.log('Preview dismissed. No writes.')
      app.exit(0)
      return
    }
    await act('deselect')
    await tab('library')
    await expect('original library focus after navigating', 'active==="' + id + '"')
    await act('filter')
    await snap('filter')
    await act('filter')
    await click('.card .identity', 0, [], 2)
    await until('movie.currentTime>.12')
    if (!baseline)
      await playlistMenu({ wc, point, move, js, wait, expect }, '#queue .qrow:not(.on) .thumb')
    await key('K')
    await expect('keyboard K pauses', 'movie.paused')
    await key('Right')
    await click('#timeline')
    await expect(
      'seek bar jumps halfway through the clip',
      'Math.abs(movie.currentTime-mediaLength()/2)<.1'
    )
    if (!baseline) {
      for (const keyName of ['N', 'I', 'O', 'X', '[', ']']) await key(keyName)
      await expect(
        'old shortcuts leave normal playback alone',
        "!$('modal').open && !movie.loop && movie.paused && Math.abs(movie.currentTime-mediaLength()/2)<.1"
      )
      await expect(
        'single video with compact controls',
        "document.querySelectorAll('#screen video').length===1&&!document.querySelector('#notePins,#marks,#range,#guides,#wipe,#second,.noteBlock,[data-act=exportNotes]')&&!document.body.innerText.includes('审片')"
      )
      await key('R')
      await expect(
        'single-clip loop enabled',
        "movie.loop&&document.querySelector('#deck [data-act=loop]').getAttribute('aria-pressed')==='true'"
      )
      await key('G')
      await wc.insertText('3.5')
      await key('Return')
      await until('!movie.seeking')
      await expect(
        'jump by seconds and show elapsed time',
        "Math.abs(movie.currentTime-3.5)<.001&&movie.paused&&$('tc').textContent==='00:03'"
      )
      await key('G')
      await wc.insertText('99:59:59:00')
      await key('Return')
      await expect('invalid time rejected', "!!$('dialogError')&&$('modal').open")
      await key('Escape')
      await api.scan()
      await until('!remaining')
      await expect('rescan leaves player in place', "mode==='player'&&movie.paused&&movie.loop")
      await click('#inspector [data-act=addTag]')
      await wc.insertText('旅行 素材')
      await key('Return')
      await click('#inspector [data-act=fav]')
      await click('#inspector .stars button[data-act=rate]', 3)
      await playerUI.inspect({ click, key, drag, move, expect, snap })
    }
    await wait(950)
    await snap('player')
    await key('Down')
    await until('movie.readyState>=2')
    await key('Up')
    await until('movie.readyState>=2')
    await key('K')
    await expect('whole-clip loop resets on changing clips', '!movie.loop')
    await click('#q')
    await wc.insertText('A002')
    await wait(180)
    await expect('queue search preserves playback', 'mode==="player"&&!!current()')
    await snap('search')
    if (!baseline) {
      await playlistMenu({ wc, point, move, js, wait, expect }, '#queue .qrow .qtext b')
      await click('#q')
      await wc.insertText('_no_result')
      await expect(
        'zero-result queue deactivates navigation',
        "movie.readyState>1&&document.querySelector('#deck [data-act=next]').disabled&&document.querySelector('#deck [data-act=prev]').disabled&&!!document.querySelector('.noResults')"
      )
      await click('.noResults [data-act=clearSearch]')
      await expect(
        'clear search keeps the player open',
        "mode==='player'&&queueSearch===''&&searchedQueue().length===db.items.length"
      )
    }
    await key('Escape')
    if (await js('mode==="player"')) await key('Escape')
    await tab('library')
    if (!baseline) {
      await expect(
        'library has no annotation category or badge',
        "!document.querySelector('[data-key=notes],.noteBlock,[data-act=exportNotes]')"
      )
      await click('#side [data-act=navTab][data-key=tags]')
      await click('#navigation [data-act=tag][data-key="旅行 素材"]')
      await expect(
        'tag navigation filters clips by exact tag',
        "filtered.length===1&&filter.tag==='旅行 素材'&&selected().fav&&!!document.querySelector('#filter .filterChip')"
      )
      await snap('tags')
      await click('#side [data-act=navTab][data-key=browse]')
      await click('[data-act=scope][data-key=fav]')
      await expect(
        'favorite and tag saved during playback',
        "filtered.length===1&&selected().tags.includes('旅行 素材')"
      )
    }
    await click('[data-act=scope][data-key=all]')
    if (!baseline) {
      await click('#q')
      await wc.insertText('旅行 素材')
      await expect('multi-word tag search', 'filtered.length===1&&selected().fav&&selected().rating===4')
      await click('#clearSearch')
      await act('filter')
      await js("document.querySelector('#filter [data-filter=rating]').focus()")
      await key('Down')
      await expect('filter by rating using keyboard', "filter.rating==='1'&&filtered.length===1")
      await key('Down')
      await expect(
        'filter preserves keyboard focus',
        "document.activeElement.dataset.filter==='rating'&&filter.rating==='3'&&filtered.length===1"
      )
      await js("document.querySelector('#filter [data-filter=duration]').focus()")
      await key('Down')
      await act('filter')
      await expect(
        'collapsed controls retain readable filters',
        "document.querySelectorAll('.filterChip').length===2&&filtered.length===1"
      )
      await snap('chips')
      await tab('storage')
      await expect(
        'storage uses the same filters',
        "document.querySelectorAll('.filterChip').length===2&&document.querySelectorAll('.srow').length===1"
      )
      await click('#filter [data-key=duration]')
      await tab('duplicates')
      await expect(
        'duplicates expose active filters and entire matched group',
        "document.querySelectorAll('.filterChip').length===1&&displayedGroups.length===1&&displayedRows.length===2"
      )
      await click('#filter [data-key=rating]')
      await expect('removing filter restores all groups', 'displayedGroups.length===3')
      await tab('library')
    }
    if (!baseline)
      await expect(
        'star rating remains visible in grid',
        "document.querySelectorAll('.card .score').length===1"
      )
    await click('.card .identity', 10)
    await act('list')
    await expect(
      'focused row still visible after changing layout',
      `(()=>{const r=document.querySelector('article.selected')?.getBoundingClientRect(),v=$('content').getBoundingClientRect();return r&&r.top>=v.top&&r.bottom<=v.bottom})()`
    )
    await snap('list')
    if (!baseline) {
      await click('.listhead [data-key=name]')
      await expect(
        'sortable file list with focus',
        "filter.order==='name'&&filter.asc&&!!document.querySelector('article.selected')"
      )
      await click('.listhead [data-key=mtime]')
    }
    await act('grid')
    await click('[data-act=scope][data-key=invalid]')
    await click('.card .identity', 0, [], 2)
    await until("!$('error').hidden")
    await snap('invalid')
    if (!baseline) {
      await key('I')
      await key('G')
      await expect(
        'broken movie does not expose fake frame counts or actions',
        "$('tc').textContent==='--:--'&&document.querySelector('#deck .toggle').disabled&&!$('modal').open&&$('timeline').getAttribute('aria-disabled')==='true'"
      )
      fs.copyFileSync(original, invalid)
      await click('#error [data-act=retry]')
      await until("$('error').hidden&&movie.currentTime>.1")
      await expect(
        'retry opens repaired file',
        "!document.querySelector('#deck .toggle').disabled&&$('error').hidden"
      )
    }
    await key('Escape')
    await click('[data-act=scope][data-key=all]')
    await js("document.body.classList.add('mac')")
    win.setSize(1024, 680)
    await wait(300)
    await act('filter')
    await snap('narrow')
    await expect(
      'toolbar fits at 1024 px',
      "['bar','filter','status'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)"
    )
    if (!baseline) {
      await click('#q')
      await wc.insertText('J003')
      await until('filtered.length===1')
      await expect('portrait metadata', 'selected().meta.height>selected().meta.width')
      await until("document.querySelector('.card .thumb img')?.naturalWidth>0")
      await expect(
        'portrait thumbnail is a decoded portrait, not a square document icon',
        "(()=>{const img=document.querySelector('.card .thumb img');return img.naturalHeight>img.naturalWidth})()"
      )
      await key('Return')
      await until('movie.readyState>=2')
      await key('K')
      await drag('#inspectorHandle', -120)
      await expect(
        'pane resize constrained on small Mac windows',
        "$('center').offsetWidth>=590&&$('deck').scrollWidth<=$('deck').clientWidth"
      )
      await click('#inspectorHandle', 0, [], 2)
      await move({ x: 300, y: 120 })
      await snap('portrait')
      await playerUI.longReadouts({ js, expect })
      await expect('narrow player keeps controls separate', playerUI.controlsFit)
      await expect(
        'long titles clear the view options',
        "document.querySelector('[popovertarget=clipMenu]').getBoundingClientRect().right<document.querySelector('#global').getBoundingClientRect().left"
      )
      await expect(
        'narrow portrait fits',
        "['bar','deck','status','inspector','side'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)"
      )
      await key('Escape')
      await click('#clearSearch')
      await act('filter')
    }
    if (!baseline) {
      await click('.card .identity', 0)
      await click('.card .identity', 1, ['shift'])
      await expect(
        'mac header and multi toolbar fit at 1024 px',
        "document.querySelector('header').scrollWidth<=innerWidth+1&&$('bulk').scrollWidth<=$('bulk').clientWidth+1"
      )
      await expect(
        'multi selection provides playback without export or comparison',
        "chosen.size===2&&!!document.querySelector('#bulk [data-act=playSelected]')&&!document.querySelector('[data-act=exportNotes],[data-act=compare]')"
      )
      await snap('narrowBatch')
      await click('#bulk [data-act=deselect]')
      await act('list')
      await snap('narrowList')
      await act('grid')
    }
    await require('./open-settings.cjs')(click, until)
    await snap('settings')
    await click('#modal [data-act=remove]')
    await expect('removing an index needs confirmation', 'db.roots.length===1')
    await key('Escape')
    if (!baseline) {
      await click('[data-act=scope][data-key=all]')
      await click('.card .identity', 0, [], 2)
      await until('movie.currentTime>.05')
      const unloaded = root + ' (ejected)'
      fs.renameSync(root, unloaded)
      await api.scan()
      await until("!!current()?.offline&&!$('error').hidden")
      await expect(
        'disconnect pauses playback and disables file operations',
        "!document.querySelector('#inspector .actions')&&!document.querySelector('#error [data-act=external]')&&movie.paused&&!!document.querySelector('#error [data-act=retry]')"
      )
      await playlistMenu({ wc, point, move, js, wait, expect }, '#queue .qrow.on .qtext b', true)
      await snap('offline')
      fs.renameSync(unloaded, root)
      await click('#error [data-act=retry]')
      await until("!current()?.offline&&$('error').hidden&&movie.currentTime>.05")
      await expect(
        'reconnected volume restores playback',
        "!!document.querySelector('#inspector .actions')&&!movie.paused"
      )
      await key('Escape')
      await click('.card .identity', 0)
      await click('#inspector [data-act=rename]')
      await wc.insertText('只测试预览')
      fs.copyFileSync(portrait, invalid)
      await api.scan()
      await until('!remaining&&!task.task')
      await click('#modal [data-act=planRename]')
      await expect(
        'replacement cannot inherit a pending rename',
        "!!$('dialogError')&&!$('modal').querySelector('[data-act=apply]')"
      )
      await key('Escape')
      const stored = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'library-v2.json')))
      assert.ok(stored.items.find((x) => x.path === original).tags.includes('旅行 素材'))
      await js('location.reload()').catch(() => {})
      await until('typeof db!=="undefined"&&db?.items?.length>=16')
      await expect(
        'reload reads persisted favorites and tags',
        "db.items.some(x=>x.fav&&x.tags.includes('旅行 素材'))"
      )
      if (process.argv.includes('--stress'))
        await require('./stress.cjs')({
          win,
          js,
          wait,
          until,
          snap,
          click,
          move,
          act,
          key,
          wc,
          expect,
          tab
        })
    }
    console.log('Errors:', errors, 'Failures:', failures, 'Screens:', out)
    app.exit(!baseline && (errors.length || failures.length) ? 1 : 0)
  } catch (e) {
    console.log('ERROR', e)
    await snap('fail')
    app.exit(1)
  }
}
