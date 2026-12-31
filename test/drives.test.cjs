const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { describe, sourceState } = require('../app/drives.cjs')
const { scan } = require('../app/library.cjs')

const mount = '/Volumes/USB CAMERA'
const device = {
  MountPoint: mount,
  Internal: false,
  DeviceIdentifier: 'disk3s1',
  BusProtocol: 'USB',
  Removable: false,
  Ejectable: true,
  VolumeUUID: 'camera'
}
const usb = { mount, uuid: 'camera', usb: true }

test('USB SSDs with fixed media and other external physical disks are discoverable', () => {
  assert.deepEqual(describe(mount, device), usb)
  assert.deepEqual(
    describe(mount, { ...device, BusProtocol: 'Thunderbolt', VolumeUUID: '', DiskUUID: 'volume' }),
    { ...usb, uuid: 'volume', usb: false }
  )
})

test('only physical mounted volumes qualify, not aliases, system or network locations', () => {
  for (const diff of [
    { Internal: true },
    { OSInternalMedia: true },
    { MountPoint: '/' },
    { DeviceIdentifier: '' },
    { BusProtocol: 'Disk Image' },
    { BusProtocol: 'Network' },
    { BusProtocol: '', VirtualOrPhysical: 'Virtual' }
  ])
    assert.equal(describe(mount, { ...device, ...diff }), null)
  const folder = mount + '/DCIM'
  assert.equal(describe(folder, { ...device, MountPoint: folder }), null)
})

test('remember the selected volume only and keep its ID during disconnect or name collision', () => {
  const other = { ...usb, mount: mount + ' 2', uuid: 'other' }
  const roots = [mount, '/Users/me/Movies']
  const { driveIds, unavailable } = sourceState(roots, {}, [usb, other])
  assert.deepEqual(driveIds, { [mount]: usb.uuid })
  assert.equal(unavailable.size, 0)
  for (const connected of [[], [other], [{ ...usb, uuid: 'other' }]]) {
    const result = sourceState(roots, driveIds, connected)
    assert.deepEqual(result.driveIds, driveIds)
    assert.deepEqual([...result.unavailable], [mount])
  }
  assert.deepEqual(sourceState([], driveIds, [usb]).driveIds, {})
})

test('a selected subfolder stays isolated when a different volume takes the same path', () => {
  const folder = mount + '/DCIM'
  const sources = [folder, mount + ' 2/DCIM']
  const { driveIds } = sourceState(sources, {}, [usb])
  assert.deepEqual(driveIds, { [mount]: usb.uuid })
  assert.deepEqual(
    [...sourceState(sources, driveIds, [{ ...usb, uuid: 'different' }]).unavailable],
    [folder]
  )
  assert.equal(sourceState(sources, driveIds, [usb]).unavailable.size, 0)
})

test('a stale mount directory cannot replace offline clips and reconnect preserves user data', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'rs-drive-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  for (const dir of ['DCIM', '$RECYCLE.BIN', 'System Volume Information', '.Trashes']) {
    await fs.mkdir(path.join(root, dir))
    await fs.writeFile(path.join(root, dir, 'shot.MOV'), 'test')
  }
  const { items } = await scan([root])
  assert.equal(items.length, 1)
  assert.equal(items[0].folder, path.join(root, 'DCIM'))
  const attrs = { fav: true, tags: ['收藏'], position: 2.25, last: 1234 }
  Object.assign(items[0], attrs)
  items[0].stamp = items[0].stamp.replace(/^[^:]+/, 'old-device-number')
  const offline = await scan([root], items, undefined, undefined, [], [], new Set([root]))
  assert.deepEqual(offline.offline, [root])
  assert.equal(offline.dirs, 0)
  assert.equal(offline.items[0].offline, true)
  const restored = await scan([root], offline.items)
  assert.equal(restored.items.length, 1)
  assert.equal(restored.items[0].offline, false)
  for (const [k, v] of Object.entries(attrs)) assert.deepEqual(restored.items[0][k], v)
})
