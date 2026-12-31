// Normally records the renderer only. PRIVATE_TEST_XVFB may point at a dedicated
// virtual display owned by a headless test. Never use it on a shared desktop.
// The short click ring is visual feedback for the recording only.
const { spawn } = require('node:child_process')
const path = require('node:path')
const { once } = require('node:events')
module.exports = async ({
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
}) => {
  await api.duplicates()
  await until('!task.task&&db.groups.length===3&&!thumbBusy')
  await tab('duplicates')
  await until("document.querySelectorAll('.duplicate .thumb img:not([hidden])').length>=4")
  await tab('library')
  await until("$('toast').hidden&&!thumbBusy")
  await js(`document.addEventListener('pointerdown',e=>{
    const ring=document.createElement('div')
    ring.style='position:fixed;pointer-events:none;z-index:2147483646;left:'+(e.clientX-15)+'px;top:'+(e.clientY-15)+'px;background:#69beff4d;width:30px;height:30px;border:2px solid #9cdaff;border-radius:50%;box-shadow:0 0 4px #002640'
    document.body.append(ring)
    const a=ring.animate([{opacity:1,transform:'scale(.45)'},{opacity:0,transform:'scale(1.4)'}],{duration:480})
    a.onfinish=()=>ring.remove()
  },true)`)
  await move({ x: 24, y: 42 })
  const sample = await wc.capturePage(),
    size = sample.getSize(),
    fps = 20
  if (sample.toBitmap().length !== size.width * size.height * 4)
    throw Error('Recording needs a scale factor of 1')
  const dest = path.join(out, 'ReelShelf-2.3-demo.mp4')
  const bounds = win.getContentBounds()
  const isolated =
    process.platform === 'linux' &&
    /^:\d+$/.test(process.env.DISPLAY || '') &&
    process.env.PRIVATE_TEST_XVFB === process.env.DISPLAY
  const input = isolated
    ? [
        '-f',
        'x11grab',
        '-draw_mouse',
        '0',
        '-video_size',
        size.width + 'x' + size.height,
        '-framerate',
        '25',
        '-i',
        process.env.DISPLAY + '+' + bounds.x + ',' + bounds.y
      ]
    : [
        '-f',
        'rawvideo',
        '-pixel_format',
        'bgra',
        '-video_size',
        size.width + 'x' + size.height,
        '-framerate',
        String(fps),
        '-i',
        'pipe:0'
      ]
  console.log('Demo', bounds, size, isolated ? 'isolated virtual display' : 'render snapshots')
  const proc = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      ...input,
      '-an',
      '-vf',
      'crop=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'veryfast',
      '-crf',
      '17',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      dest
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  const completed = once(proc, 'close'),
    started = Date.now()
  let stop = false,
    frames = 0,
    fresh = 0
  const run = async () => {
    while (!stop) {
      const frame = (await wc.capturePage()).toBitmap()
      if (frame.length !== size.width * size.height * 4) throw Error('Recording dimensions changed')
      fresh++
      const current = Math.floor(((Date.now() - started) * fps) / 1000)
      do {
        if (!proc.stdin.write(frame)) await once(proc.stdin, 'drain')
      } while (++frames <= current)
      const delay = started + (frames * 1000) / fps - Date.now() - 10
      if (delay > 0) await wait(delay)
    }
  }
  const recording = isolated ? Promise.resolve() : run()
  try {
    await wait(1350)
    await move(await point('.card .thumb', 0, 0.3))
    await until('hoverVideo&&hoverVideo.currentTime>.12')
    await wait(500)
    for (const x of [0.34, 0.4, 0.46, 0.52, 0.58, 0.64, 0.7])
      await move(await point('.card .thumb', 0, x))
    await wait(350)
    await click('.card .identity', 0, [], 2)
    await until('movie.currentTime>1.55')
    await key('K')
    await click('#timeline')
    await wait(700)
    await key('G')
    await wait(400)
    await wc.insertText('3.5')
    await wait(850)
    await key('Return')
    await wait(450)
    await click('#inspector [data-act=fav]')
    await click('#inspector .stars button[data-act=rate]', 3)
    await move({ x: 45, y: 42 })
    await wait(1100)
    await snap('demo-player')
    await key('Escape')
    await wait(950)
    await click('.card .identity', 1)
    await click('.card .identity', 2, [process.platform === 'darwin' ? 'meta' : 'control'])
    await wait(1150)
    await click('#bulk [data-act=playSelected]')
    await until('movie.currentTime>.5')
    await wait(1400)
    await key('Down')
    await wait(1750)
    await move({ x: 32, y: 35 })
    await wait(700)
    await key('Escape')
    await wait(320)
    await key('Escape')
    await tab('storage')
    await wait(1750)
    await click('.srow', 0)
    await wait(1200)
    await act('backAnalysis')
    await wait(800)
    await tab('duplicates')
    await wait(1400)
    await click('.duplicate .identity', 0)
    await click('.duplicate .identity', 1, ['shift'])
    await wait(1350)
    await tab('library')
    await wait(750)
    await click('[data-act=scope][data-key=fav]')
    await wait(800)
    await click('#inspector [data-act=play]')
    await until('movie.readyState>=2&&!movie.seeking')
    await move({ x: 40, y: 35 })
    await wait(1900)
  } finally {
    stop = true
    await recording
    proc.stdin.end(isolated ? 'q' : undefined)
    const [code] = await completed
    if (code !== 0) throw Error('ffmpeg exit ' + code)
    console.log(
      'Recorded',
      dest,
      isolated ? 'from virtual display' : frames + ' frames, ' + fresh + ' captures'
    )
  }
}
