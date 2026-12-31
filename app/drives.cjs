'use strict'
const fs = require('node:fs')
const path = require('node:path')
const execFile = require('node:util').promisify(require('node:child_process').execFile)
const { parse } = require('plist')

function describe(mount, info) {
  // Fixed USB SSDs often report Removable=false. Check the bus and the
  // actual mount point, never a folder's display name or the eject flag alone.
  if (
    path.dirname(mount) !== '/Volumes' ||
    info.MountPoint !== mount ||
    info.Internal !== false ||
    info.OSInternalMedia ||
    !info.DeviceIdentifier ||
    /disk image|virtual|network/i.test(info.BusProtocol || '') ||
    (info.VirtualOrPhysical === 'Virtual' && info.BusProtocol !== 'USB')
  )
    return null
  if (info.BusProtocol !== 'USB' && !info.RemovableMediaOrExternalDevice && !info.Ejectable) return null
  return { mount, uuid: info.VolumeUUID || info.DiskUUID || '', usb: info.BusProtocol === 'USB' }
}

async function discover() {
  if (process.platform !== 'darwin') return []
  const entries = await fs.promises.readdir('/Volumes', { withFileTypes: true })
  const mounted = entries.filter((d) => d.isDirectory() && !d.name.startsWith('.'))
  const results = await Promise.all(
    mounted.map(async (d) => {
      const mount = path.join('/Volumes', d.name)
      try {
        const { stdout } = await execFile('/usr/sbin/diskutil', ['info', '-plist', mount], {
          timeout: 5000
        })
        return describe(mount, parse(stdout))
      } catch {
        // Non-disk mounts and volumes that disappear during discovery are normal.
        return null
      }
    })
  )
  return results.filter(Boolean).sort((a, b) => a.mount.localeCompare(b.mount))
}

function sourceState(sources, known, mounted) {
  const driveIds = {},
    unavailable = new Set()
  // A single selected subfolder also belongs to its volume. Tracking the
  // mount's identity must never expand the set of directories we scan.
  const connected = new Map(mounted.map((d) => [d.mount, d]))
  const mounts = [...new Set([...Object.keys(known), ...connected.keys()])]
  for (const root of sources) {
    const mount = mounts.find((p) => root === p || root.startsWith(p + '/'))
    if (!mount) continue
    const drive = connected.get(mount)
    const uuid = known[mount] || drive?.uuid || ''
    driveIds[mount] = uuid
    if (!drive || (uuid && uuid !== drive.uuid)) unavailable.add(root)
  }
  return { driveIds, unavailable }
}

// Directory notifications are fast but can arrive before Disk Arbitration
// has finished mounting. A slow fallback also handles missed notifications.
function observe(refresh) {
  let timer, watcher
  const changed = () => {
    clearTimeout(timer)
    timer = setTimeout(refresh, 700)
  }
  try {
    watcher = fs.watch('/Volumes', { persistent: false }, changed)
    watcher.on('error', changed)
  } catch {}
  const poll = setInterval(refresh, 30000)
  poll.unref()
  return () => {
    clearTimeout(timer)
    clearInterval(poll)
    watcher?.close()
  }
}
module.exports = { describe, discover, sourceState, observe }
