const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const drives = require('../app/drives.cjs')

// Only the mount list is simulated. The real scanner, renderer and player
// use original test fixtures in a disposable library.
module.exports = async function usb({ api, dir, root, wc, js, until, check, click, out }) {
  const mount = path.join(dir, 'USB CAMERA'),
    folder = path.join(mount, 'DCIM')
  fs.mkdirSync(folder, { recursive: true })
  fs.copyFileSync(path.join(root, 'test.mov'), path.join(folder, 'Clip 01.mov'))
  fs.copyFileSync(path.join(root, 'test.mp4'), path.join(folder, 'Clip 02.mp4'))
  const row = '#side [data-act=scanDrive]'
  const connected = [{ mount, uuid: 'test-uuid', usb: true }]
  const discover = drives.discover
  let media = connected
  drives.discover = async () => media
  try {
    await api.refreshDrives()
    await until("!!document.querySelector('#side [data-act=scanDrive]')")
    await check(
      "!db.items.length && db.roots.length===0 && document.querySelector('#side [data-act=scanDrive]').textContent.includes('USB CAMERA')"
    )
    await assert.rejects(api.scanDrive({ mount: dir, uuid: 'test-uuid' }), /断开/)
    const capture = async (name, height = 504) => {
      const bounds = await js(
        `(()=>{const r=$('side').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:Math.min(${height},r.height)}})()`
      )
      fs.writeFileSync(path.join(out, name + '.png'), (await wc.capturePage(bounds)).toPNG())
    }
    await capture('usb-ready')
    const point = await js(
      `(()=>{const r=document.querySelector('${row}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`
    )
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 })
    await until('db.items.length===2 && !remaining && filter.folder===db.roots[0]')
    await check(
      "filtered.length===2 && db.roots.length===1 && db.driveIds[filter.folder]==='test-uuid' && document.querySelectorAll('#side [data-act=folder]').length===2"
    )
    await capture('usb-added')
    await click('fav')
    await click('play')
    await until('movie.currentTime>.12')
    await click('toggle')
    const aligned = `(()=>{const rect=s=>document.querySelector(s).getBoundingClientRect()
      return rect('#side .paneTitle').left-rect('#side').left===10 &&
        rect('#side .paneTitle').right<rect('#side [data-act=side]').left &&
        document.querySelector('#side .paneTitle small').textContent==='2' &&
        rect('#side [role=switch] span').left===rect('#side .paneTitle').left})()`
    await check(aligned)
    await capture('playlist', 186)
    await click('continuous')
    await check('continuous && ' + aligned)
    await capture('playlist-on', 186)
    await click('continuous')
    await check('!continuous && ' + aligned)
    await click('back')
    // Lose the mount between the initial identity check and the commit.
    let reads = 0
    drives.discover = async () => (++reads === 1 ? connected : [])
    await assert.rejects(api.scanDrive(connected[0]), /已保留原索引/)
    await check('db.items.length===2 && db.items.every(x=>!x.offline)')
    media = []
    drives.discover = async () => media
    await until('db.items.length===2&&db.items.every(x=>x.offline)&&db.offline.length===1')
    await check(
      "db.items.some(x=>x.fav && x.last>0) && document.querySelector('#side [data-act=folder]').textContent.includes('离线')"
    )
    await capture('usb-offline')
    media = [{ ...connected[0], uuid: 'wrong-disk' }]
    await assert.rejects(api.scanDrive(media[0]), /同名/)
    await api.scan()
    await check(
      "db.items.length===2 && db.items.every(x=>x.offline) && document.querySelector('#side [data-act=folder]').textContent.includes('同名盘')"
    )
    media = connected
    await api.refreshDrives()
    await until(
      'db.items.length===2 && db.items.every(x=>!x.offline) && db.items.some(x=>x.fav && x.last>0)'
    )
    await api.scanDrive(connected[0])
    await check('db.items.length===2 && db.roots.length===1')
    await api.remove(mount)
    await until('db.items.length===0&&!db.roots.length')
    await check('!Object.keys(db.driveIds).length')
    assert.equal(fs.readdirSync(folder).length, 2)
    media = []
    await api.refreshDrives()
    await click('scope', 'all')
    console.log(
      'USB: detection, nested scan, playback, offline data, same-name disk, reconnect, deduplication, removal and playlist alignment OK'
    )
  } finally {
    drives.discover = discover
  }
}
