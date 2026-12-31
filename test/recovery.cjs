// Reuse the upgrade checks, starting with a damaged index in a fresh smoke profile.
const { app, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const catalog = require('../app/catalog.cjs')
require('./upgrade.cjs')

const profile = fs.realpathSync(app.getPath('userData'))
assert.match(path.basename(profile), /^reelshelf-test-/)
const file = path.join(profile, 'library-v2.json')
const original = JSON.parse(fs.readFileSync(file, 'utf8'))
const dir = path.join(profile, 'backups')
catalog.backupFile(dir, original, 'auto')
fs.writeFileSync(file, '{damaged')
dialog.showMessageBox = async (...args) => {
  assert.match(args.at(-1).message, /最近备份/)
  console.log('Recovery prompt OK', profile)
  return { response: 1 }
}
app.once('browser-window-created', () => {
  const saved = fs.readdirSync(profile).filter((name) => name.startsWith('library-v2.json.damaged-'))
  assert.equal(saved.length, 1)
  assert.equal(fs.readFileSync(path.join(profile, saved[0]), 'utf8'), '{damaged')
  console.log('Damaged index preserved')
})
