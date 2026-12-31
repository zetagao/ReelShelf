const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  os = require('node:os')
const { execFileSync } = require('node:child_process')
module.exports = async (win, app, api, dialog) => {
  const wc = win.webContents,
    errors = []
  wc.on('console-message', (event) => {
    if (event.level === 'error') errors.push(event.message)
    console.log('RENDER', event.message, event.lineNumber)
  })
  const js = (script) => wc.executeJavaScript(script, true)
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rs-fixtures-')))
  const root = path.join(dir, 'Fieldwork'),
    out = process.env.SNAP_DIR || dir
  fs.mkdirSync(out, { recursive: true })
  const snap = async (name) => {
    await wait(130)
    fs.writeFileSync(path.join(out, name + '.png'), (await wc.capturePage()).toPNG())
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (expr, timeout = 14000) => {
    const start = Date.now()
    while (!(await js(expr))) {
      if (Date.now() - start > timeout) throw Error('timeout ' + expr)
      await wait(80)
    }
  }
  const check = async (expr) => assert.ok(await js(expr), expr)
  const click = async (a, k = '') => js('action(' + JSON.stringify(a) + ',' + JSON.stringify(k) + ')')
  try {
    if (process.argv.includes('--upgrade')) {
      await until('db?.items?.length===1')
      const intact =
        "selected()?.fav&&selected().tags.join(',')==='旧版,精选'&&selected().rating===5&&selected().position===2.5&&db.smart[0]?.name==='原有精选'"
      await check(intact)
      await api.scan()
      await until('db.revision>0&&!remaining')
      await click('smart', 'legacy-smart')
      await check(intact)
      await check('db.files.length===0&&selected().meta.frames===192')
      await click('play')
      await until('movie.currentTime>=2.5&&movie.currentTime<4&&!movie.paused')
      await js('pause()')
      await check(
        "!movie.loop&&!current().review&&db.smart.length===1&&!document.querySelector('[data-key=notes],.noteBlock,#notePins,#wipe,#second')"
      )
      await click('back')
      await api.scan()
      const stored = JSON.parse(
        fs.readFileSync(path.join(app.getPath('userData'), 'library-v2.json'), 'utf8')
      )
      assert.equal(stored.items[0].tags[1], '精选')
      assert.equal(stored.items[0].rating, 5)
      assert.deepEqual(stored.items[0].review, {
        start: 5,
        end: 7,
        loop: true,
        notes: [{ t: 5.5, text: '旧记录' }]
      })
      assert.equal(stored.smart[1].filter.scope, 'notes')
      assert.deepEqual(errors, [])
      await snap('upgrade')
      console.log(
        'Upgrade OK. Legacy favorite, tags, rating, resume, smart folder and dormant metadata retained.'
      )
      app.exit(0)
      return
    }
    fs.mkdirSync(root)
    if (process.env.SAMPLE_DIR)
      fs.cpSync(process.env.SAMPLE_DIR, root, { recursive: true, preserveTimestamps: true })
    else {
      for (const ext of ['mov', 'mp4']) {
        execFileSync('ffmpeg', [
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'testsrc2=s=640x360:r=24:d=8',
          '-f',
          'lavfi',
          '-i',
          'anullsrc=cl=stereo:r=48000',
          '-t',
          '8',
          '-c:a',
          'aac',
          '-pix_fmt',
          'yuv420p',
          '-c:v',
          'libx264',
          root + '/test.' + ext
        ])
      }
    }
    await until('!!db')
    if (process.argv.includes('--v3')) {
      await require('./v3.cjs')({ api, dir, root, wc, js, until, check, click, snap, out, wait, dialog })
      assert.deepEqual(errors, [])
      console.log('ReelShelf 3 integration OK', dir)
      app.exit(0)
      return
    }

    if (process.platform === 'darwin' && process.argv.includes('--mac-native')) {
      const brand = async (name) => {
        const bounds = await js(`(()=>{
          const mark=document.querySelector('header .brand img')
          const logo=mark.getBoundingClientRect(), title=document.querySelector('header .brand').getBoundingClientRect()
          return {loaded:mark.complete && mark.naturalWidth>0,x:logo.left,size:logo.width,clear:title.right<$('tabs').getBoundingClientRect().left}
        })()`)
        assert.ok(bounds.loaded && bounds.clear && bounds.size >= 19)
        if (win.isFullScreen()) assert.ok(bounds.x >= 6 && bounds.x <= 10)
        else {
          const buttons = win.getWindowButtonPosition()
          assert.equal(bounds.x, buttons.x + 65)
        }
        fs.writeFileSync(
          path.join(out, name + '.png'),
          (await wc.capturePage({ x: 0, y: 0, width: 520, height: 68 })).toPNG()
        )
        console.log(name, bounds)
      }
      await brand('header')
      await click('full')
      await until("isFull && document.body.classList.contains('full')")
      await brand('header-full')
      await click('full')
      await until("!isFull && !document.body.classList.contains('full')")
      await brand('header-restored')
    }
    const sidebar = await js(`(() => {
      const rect = s => document.querySelector(s).getBoundingClientRect()
      const side = rect('#side'), title = rect('#side .paneTitle')
      const search = rect('#side .folderSearch'), toggle = rect('#side [data-act=side]')
      const tabs = rect('#side .paneTabs')
      return { x: side.left, y: side.top, width: side.width, height: search.bottom-side.top+8,
        aligned: title.left===search.left && title.left-side.left===10 &&
          title.right<toggle.left && toggle.right>side.right-12 && tabs.left===side.left &&
          tabs.width===$('side').clientWidth }
    })()`)
    assert.ok(
      sidebar.aligned,
      'Library heading should line up with folder search and leave the toggle on the right'
    )
    const { x, y, width, height } = sidebar
    fs.writeFileSync(
      path.join(out, 'sidebar.png'),
      (await wc.capturePage({ x, y, width, height })).toPNG()
    )
    await snap('empty')
    if (process.platform === 'darwin' && !process.env.SAMPLE_DIR)
      await require('./usb.cjs')({ api, dir, root, wc, js, until, check, click, out })
    dialog.showOpenDialog = async () => ({ filePaths: [root] })
    await api.add('add')
    await until('db.items.length>=2&&!remaining')
    await check('db.items.every(x=>x.meta?.width>0)')
    await js("edit('addTag','精选',[active])")
    await click('rate', '4')
    await click('fav')
    await js("changeFilter({ext:'MOV'}); action('saveSmart')")
    await js("$('labelInput').value='MOV 素材'")
    await click('confirmSmart')
    await check("db.smart.length===1&&filtered.every(x=>x.ext==='MOV')")
    await click('scope', 'all')
    await until(
      "document.querySelectorAll('.card img:not([hidden])').length>=Math.min(9,filtered.length)"
    )
    await until('!thumbBusy')
    await wait(160)
    await snap('grid')
    const previewPoint = await js(`(() => {
      const r = document.querySelector('.card .thumb').getBoundingClientRect()
      return {x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2)}
    })()`)
    win.focus()
    await wait(150)
    wc.sendInputEvent({ type: 'mouseMove', x: previewPoint.x, y: 48 })
    await wait(100)
    wc.sendInputEvent({ type: 'mouseMove', ...previewPoint })
    await until('hoverId===filtered[0].id')
    await until('hoverVideo&&hoverVideo.currentTime>0&&hoverVideo.muted')
    await until("!!document.querySelector('.card .thumb.preview')")
    wc.sendInputEvent({ type: 'mouseMove', x: previewPoint.x + 23, y: previewPoint.y })
    await until('hoverVideo?.paused&&hoverVideo.currentTime>hoverVideo.duration*.5')
    console.log('Hover preview and horizontal scrub OK.')
    await js('stopHover()')
    await click('list')
    await snap('list')
    await click('grid')
    await click('filter')
    await snap('filters')
    await click('filter')
    await js("document.querySelector('.card').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))")
    await until('movie.currentTime>.3')
    if (!process.env.SAMPLE_DIR) {
      await check("db.items.every(x=>x.meta.audio.includes('AAC')&&x.meta.audio.includes('2 ch'))")
      const decoded = await js('movie.webkitAudioDecodedByteCount')
      if (typeof decoded === 'number') assert.ok(decoded > 0)
      await click('mute')
      await check('movie.muted')
      await click('mute')
      await check('!movie.muted')
      console.log('AAC tracks and mute controls OK. Decoded bytes:', decoded)
      if (process.platform === 'darwin' && process.argv.includes('--mac-native')) {
        await js('pause()')
        const { nativeImage } = require('electron')
        const id = await js('playerId')
        const clip = api.initial().db.items.find((x) => x.id === id)
        const before = fs.readFileSync(clip.path)
        const thumbnail = await nativeImage.createThumbnailFromPath(clip.path, {
          width: 480,
          height: 270
        })
        assert.ok(!thumbnail.isEmpty() && thumbnail.getSize().width >= 100)
        console.log('Native thumbnail OK', thumbnail.getSize())
        await click('proxy', id)
        await until("movie.src.startsWith('reel://proxy/')&&movie.currentTime>.1&&available()")
        await js('pause()')
        assert.ok(fs.readFileSync(clip.path).equals(before))
        console.log('avconvert playback OK. Original unchanged.')
        await click('full')
        await until("isFull && getComputedStyle($('bar')).display==='none'")
        assert.ok(win.isFullScreen())
        await snap('native-fullscreen')
        await click('full')
        await until("!isFull && getComputedStyle($('bar')).display!=='none'")
        console.log('Native fullscreen enter and exit OK.')
        await click('pip')
        await until('document.pictureInPictureElement===movie')
        await click('pip')
        await until('!document.pictureInPictureElement')
        console.log('Picture in picture enter and exit OK.')
        await js('play(playerId)')
        await until("movie.src.startsWith('reel://media/')&&movie.currentTime>.1")
      }
    }
    await js('pause();seek(1)')
    await until('movie.readyState===4&&!movie.seeking')
    await js("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
    await check('movie.currentTime>1.02&&movie.currentTime<1.06')
    await click('loop')
    await check("movie.loop && !document.querySelector('#notePins,#marks,#range,#guides,#wipe,#second')")
    await js('seek(2.5)')
    await wait(1050)
    await snap('player')
    await js('seek(mediaLength()-.25);resume()')
    await until('movie.currentTime>.1&&movie.currentTime<2&&!movie.paused')
    await js('pause()')
    await click('back')
    await check('mode==="library"&&selected().fav&&selected().tags[0]==="精选"&&selected().position>0')
    await js('selectActive(filtered[0].id,true);selectActive(filtered[1].id,true)')
    await click('playSelected')
    await until('movie.currentTime>.15&&queueList().length===2')
    await check('!movie.loop && playerId===queueList()[0].id')
    await click('next')
    await until('playerId===queueList()[1].id&&movie.currentTime>.1')
    await js('pause()')
    await snap('queue')
    await click('back')
    await click('deselect')
    await click('mode', 'storage')
    await wait(250)
    await snap('storage')
    await js("document.querySelector('.srow').click()")
    await check(
      "mode==='library'&&filter.direct&&filtered.length&&filtered.every(x=>x.folder===filter.folder)"
    )
    await click('scope', 'all')
    const src = await js('filtered[0].path')
    const copy = path.join(root, 'Copy' + path.extname(src))
    fs.copyFileSync(src, copy)
    await api.scan()
    await until('!remaining')
    await click('mode', 'duplicates')
    await click('duplicates')
    await until('db.groups.length>0')
    await until("document.querySelectorAll('.duplicate .thumb img:not([hidden])').length>=2")
    await snap('duplicates')
    await click('selectAll')
    await click('trash')
    await check("$('modal').open&&$('modal').innerText.includes('警告')")
    await click('close')
    await click('deselect')
    assert.ok(fs.existsSync(copy))
    const transcode = path.join(root, 'compressed.mp4')
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-i',
      src,
      '-vf',
      'scale=480:-2',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      transcode
    ])
    await api.scan()
    await until('!remaining')
    await js("dupMode='visual';render(true)")
    await click('duplicates')
    await check('visualGroups.some(g=>g.length>=3)&&visualSkipped===0')
    await snap('similar')
    fs.renameSync(root, root + '-offline')
    await api.scan()
    await until('db.items.every(x=>x.offline)')
    await check('!visualChecked&&!visualGroups.length&&!displayedRows.length')
    fs.renameSync(root + '-offline', root)
    await api.scan()
    await until('db.items.every(x=>!x.offline)')
    await check('!visualChecked&&!visualGroups.length')
    await click('scope', 'all')
    await click('mode', 'library')
    await click('selectAll')
    await js("document.body.classList.add('mac')")
    win.setSize(1024, 680)
    await until('!thumbBusy')
    await wait(750)
    await snap('narrow')
    await check("['bar','bulk','global'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)")
    await click('deselect')
    await click('settings')
    await snap('settings')
    await click('close')
    await js('changeFilter({q:"Copy"})')
    await check('filtered.length===1')
    await click('rename')
    await js("$('prefix').value='Shot_001'")
    await click('planRename')
    dialog.showMessageBox = async () => ({ response: 0 })
    await click('apply')
    assert.ok(fs.existsSync(copy))
    await click('rename')
    await js("$('prefix').value='Shot_001'")
    await click('planRename')
    dialog.showMessageBox = async () => ({ response: 1 })
    await click('apply')
    assert.ok(!fs.existsSync(copy))
    const renamed = 'Shot_001' + path.extname(src)
    assert.ok(fs.existsSync(path.join(root, renamed)))
    await js('changeFilter({q:"Shot_001"})')
    const target = path.join(dir, 'new folder')
    fs.mkdirSync(target)
    dialog.showOpenDialog = async () => ({ filePaths: [target] })
    await click('move')
    await click('apply')
    assert.ok(fs.existsSync(path.join(target, renamed)))
    assert.equal(fs.readFileSync(path.join(target, renamed)).compare(fs.readFileSync(src)), 0)
    const pair = api.initial().db.items.slice(0, 2)
    assert.equal(pair.length, 2)
    const conflict = await api.preview({
      ids: pair.map((x) => x.id),
      op: 'rename',
      prefix: 'Risk_',
      start: 5,
      numbered: true
    })
    const deferred = conflict.rows.at(-1)[1]
    dialog.showMessageBox = async () => {
      fs.writeFileSync(deferred, 'new file', { flag: 'wx' })
      return { response: 1 }
    }
    await assert.rejects(api.apply(conflict.token), /已完成 0 项/)
    assert.equal(fs.readFileSync(deferred, 'utf8'), 'new file')
    assert.equal(fs.existsSync(conflict.rows[0][1]), false)
    assert.ok(pair.every((x) => fs.existsSync(x.path)))
    await assert.rejects(api.apply(conflict.token), /预览已过期/)
    assert.deepEqual(errors, [])
    console.log('Smoke OK. Temporary fixtures and screenshots:', dir, out)
    app.exit(0)
  } catch (e) {
    console.error(e)
    await snap('fail')
    app.exit(1)
  }
}
