const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
module.exports = async ({ js, click, until, key, wc, expect, api, dialog, dir, original, snap }) => {
  const parent = path.join(dir, '临时看片')
  fs.mkdirSync(parent)
  const clips = ['日出 01', '日出 02', '不要索引'].map((name) => {
    const p = path.join(parent, name + path.extname(original))
    fs.copyFileSync(original, p)
    return p
  })
  dialog.showOpenDialog = async () => ({ filePaths: [clips[0]] })
  await click('#content [data-act=openFiles]')
  await until('mode==="player"&&movie.currentTime>.12&&!remaining')
  await key('K')
  await expect(
    'open a single movie without scanning siblings',
    'db.items.length===1&&db.files.length===1&&!db.roots.length&&current().individual&&queueList().length===1'
  )
  await click('#inspector [data-act=fav]')
  await key('Escape')
  await until("mode==='library'")
  await expect(
    'single file collection is accessible',
    "!!document.querySelector('[data-key=individual]')&&!!document.querySelector('article')&&selected().fav"
  )
  await snap('solo')
  dialog.showOpenDialog = async () => ({ filePaths: [clips[1], clips[0]] })
  await click('#global [data-act=openFiles]')
  await until("mode==='player'&&movie.currentTime>.05")
  await expect(
    'multi-file open honors chosen order without duplicates',
    "db.items.length===2&&queueList().length===2&&current().name.startsWith('日出 02')&&queueList()[1].name.startsWith('日出 01')"
  )
  await key('Escape')
  await require('./open-settings.cjs')(click, until)
  await click('#modal [data-act=remove]', 1)
  await click('#modal [data-act=confirmRemove]')
  await until('db.items.length===1&&!task.task')
  await expect('confirmed removal affects only that entry', 'db.files.length===1&&db.items[0].fav')
  assert.equal(fs.existsSync(clips[1]), true)
  await key('Escape')
  const dropped = await api.drop([clips[0]])
  assert.deepEqual(dropped, [api.initial().db.items[0].id])
  await api.drop([parent])
  await until('db.items.length===3&&!remaining&&!task.task')
  await expect(
    'adding parent merges explicit items without losing favorites',
    'db.roots.length===1&&db.files.length===0&&db.items.every(x=>!x.individual)&&db.items.filter(x=>x.fav).length===1'
  )
  // This sibling should not be discovered until we actually rescan the directory.
  const later = path.join(parent, 'later.mov')
  fs.copyFileSync(original, later)
  const isolated = path.join(dir, 'individual.mov')
  fs.copyFileSync(original, isolated)
  const [id] = await api.drop([isolated])
  await until('db.items.length===4&&!remaining')
  await expect(
    'a loose clip does not trigger a full scan',
    "db.files.length===1&&!db.items.some(x=>x.name==='later.mov')"
  )
  const renamed = await api.preview({ ids: [id], op: 'rename', prefix: 'solo-renamed', numbered: false })
  dialog.showMessageBox = async () => ({ response: 1 })
  await api.apply(renamed.token)
  const destination = path.join(dir, 'solo-renamed.mov')
  assert.equal(fs.existsSync(destination), true)
  await until("db.files.length===1&&db.files[0].endsWith('solo-renamed.mov')")
  await api.scan()
  await until('db.items.length===5&&!remaining')
  await expect(
    'renamed individual stays in scope after a full rescan',
    "db.items.filter(x=>x.individual).length===1&&db.items.some(x=>x.individual&&x.name==='solo-renamed.mov')&&db.items.some(x=>x.name==='later.mov')"
  )
  await api.remove(destination)
  await api.remove(parent)
  await until("db.items.length===0&&!task.task&&!!document.querySelector('#content [data-act=add]')")
  assert.equal(fs.readdirSync(parent).length, 4)
}
