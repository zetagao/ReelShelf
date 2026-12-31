// A legacy index including retired annotations, created inside the disposable smoke profile before
// the application's ready handler reads it. Never load a real user profile.
const { app } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
if (app.isPackaged || !process.argv.includes('--smoke') || !process.argv.includes('--upgrade'))
  throw Error('Run in a disposable --smoke --upgrade profile')
require('../app/main.cjs')
const testProfile = fs.realpathSync(app.getPath('userData'))
if (!path.basename(testProfile).startsWith('reelshelf-test-')) throw Error('No disposable profile')
const root = path.join(testProfile, 'Old Library')
fs.mkdirSync(root)
const source = path.join(root, 'legacy.mov')
execFileSync('ffmpeg', [
  '-hide_banner',
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=320x180:d=8:r=24',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  source
])
const clip = require('../app/library.cjs').makeItem(source, root, fs.statSync(source))
Object.assign(clip, {
  fav: true,
  tags: ['旧版', '精选'],
  rating: 5,
  position: 2.5,
  review: { start: 5, end: 7, loop: true, notes: [{ t: 5.5, text: '旧记录' }] },
  last: Date.now() - 180000
})
const filter = { ...require('../app/query.js').defaultFilter(), rating: '5', tag: '精选' }
const old = {
  roots: [root],
  items: [clip],
  groups: [],
  smart: [
    { name: '原有精选', id: 'legacy-smart', filter },
    { name: '旧筛选', id: 'legacy-notes', filter: { ...filter, scope: 'notes' } }
  ],
  excluded: [],
  updated: Date.now() - 120000,
  errors: [],
  cloud: [],
  offline: [],
  checked: 0
}
fs.writeFileSync(path.join(testProfile, 'library-v2.json'), JSON.stringify(old), { flag: 'wx' })
