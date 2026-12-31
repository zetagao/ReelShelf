import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { readFileSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
const { version, devDependencies } = JSON.parse(readFileSync('./package.json'))
const arch = process.argv[2] || process.arch
if (!['arm64', 'x64'].includes(arch)) throw Error('Use arm64 or x64')
if (process.platform === 'darwin') {
  execFileSync(
    '/usr/bin/swiftc',
    [
      '-O',
      '-target',
      (arch === 'arm64' ? 'arm64' : 'x86_64') + '-apple-macos13.0',
      ...(process.env.SWIFT_MODULE_CACHE ? ['-module-cache-path', process.env.SWIFT_MODULE_CACHE] : []),
      'native/Media.swift',
      '-o',
      'app/ReelMedia'
    ],
    { stdio: 'inherit' }
  )
} else if (!existsSync('app/ReelMedia'))
  throw Error('Build ReelMedia with the macOS SDK before packaging')
const [dir] = await packager({
  name: 'ReelShelf',
  dir: '.',
  platform: 'darwin',
  arch,
  overwrite: true,
  out: 'dist',
  appBundleId: 'local.reelshelf.desktop',
  appCategoryType: 'public.app-category.video',
  appVersion: version,
  icon: resolve('art/ReelShelf.icns'),
  electronZipDir: process.env.ELECTRON_ZIP_DIR,
  electronVersion: devDependencies.electron,
  asar: false,
  osxSign: false,
  ignore: [
    /^\/(?:tools|native|test|art|dist|media|docs|\.git)(?:\/|$)/,
    /^\/(?:package-lock.json|README.*|QuickStart.*|COPYRIGHT.txt|TESTING.md|\.prettier.*)$/
  ],
  extendInfo: {
    NSHumanReadableCopyright: 'Copyright © 2026 zetagao. All rights reserved.',
    CFBundleDocumentTypes: [
      {
        CFBundleTypeName: '视频文件',
        CFBundleTypeRole: 'Viewer',
        LSHandlerRank: 'Alternate',
        LSItemContentTypes: [
          'public.mpeg-4',
          'com.apple.quicktime-movie',
          'com.apple.m4v-video',
          'public.avi',
          'org.webmproject.webm',
          'org.matroska.mkv'
        ]
      }
    ],
    NSDesktopFolderUsageDescription: '索引你选择的桌面视频。',
    NSDocumentsFolderUsageDescription: '索引你选择的文稿视频。',
    NSDownloadsFolderUsageDescription: '索引你选择的下载视频。',
    NSRemovableVolumesUsageDescription: '浏览所选移动磁盘中的视频。',
    NSNetworkVolumesUsageDescription: '浏览所选网络磁盘中的视频。'
  }
})
const bundle = resolve(dir, 'ReelShelf.app')
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts })
// macOS chooses permission messages using the system language.
const localized = {
  en: [
    'Index videos you select on your Desktop.',
    'Index selected videos in Documents.',
    'Index selected videos in Downloads.',
    'Browse videos on selected external drives.',
    'Browse videos on selected network drives.'
  ],
  zh_CN: [
    '索引你选择的桌面视频。',
    '索引你选择的文稿视频。',
    '索引你选择的下载视频。',
    '浏览所选移动磁盘中的视频。',
    '浏览所选网络磁盘中的视频。'
  ]
}
for (const [lang, values] of Object.entries(localized)) {
  const folder = resolve(bundle, 'Contents', 'Resources', lang + '.lproj')
  mkdirSync(folder, { recursive: true })
  const keys = [
    'DesktopFolder',
    'DocumentsFolder',
    'DownloadsFolder',
    'RemovableVolumes',
    'NetworkVolumes'
  ]
  const entries = keys.map((k, i) => '"NS' + k + 'UsageDescription" = "' + values[i] + '";')
  writeFileSync(resolve(folder, 'InfoPlist.strings'), entries.join('\n') + '\n')
}
if (process.platform === 'darwin') {
  run('codesign', ['--force', '--deep', '--sign', '-', bundle])
  run('codesign', ['--verify', '--strict', '--deep', bundle])
} else if (process.env.RCODESIGN) {
  run(process.env.RCODESIGN, ['sign', bundle])
  run('python3', ['tools/verify.py', bundle, arch])
} else throw Error('A local ad-hoc signature requires macOS codesign or RCODESIGN')
const zip = resolve('dist', 'ReelShelf-' + version + '-' + arch + '.zip')
const entries = ['ReelShelf.app', 'LICENSE', 'LICENSES.chromium.html']
for (const doc of ['QuickStart.txt', 'QuickStart.en.txt', 'COPYRIGHT.txt']) {
  copyFileSync(doc, resolve(dir, doc))
  entries.push(doc)
}
run('zip', ['-q', '-y', '-r', '-FS', zip, ...entries], { cwd: dir })
console.log(zip)
