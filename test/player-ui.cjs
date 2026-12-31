// Run against the regular temporary library, without reaching into the user's index.
const controlsFit = `(() => {
  const deck = $('deck').getBoundingClientRect()
  const visible = [...document.querySelectorAll('.transport button, .transport select')]
    .filter(el=>!el.closest('[popover]') && el.offsetWidth)
    .map(el=>el.getBoundingClientRect()).sort((a,b)=>a.left-b.left)
  return visible.every((r,i)=>r.left>=deck.left && r.right<=deck.right && (!i || r.left>=visible[i-1].right-.5))
})()`
const visible = (
  selector
) => `(()=>{const r=document.querySelector('${selector}').getBoundingClientRect()
    return r.width>0 && r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight})()`
async function inspect({ click, key, drag, move, expect, snap }) {
  await expect(
    'player toolbar spans both panels, transport centered',
    `
    $('bar').clientWidth===innerWidth && document.querySelector('footer').offsetHeight===0 &&
    Math.abs(document.querySelector('.toggle').getBoundingClientRect().x+14 -
    ($('screen').getBoundingClientRect().x+$('screen').clientWidth/2))<2`
  )
  await expect('transport has no overlapping targets', controlsFit)
  await expect(
    'frame ruler and current frame follow the current media',
    "$('ruler').children.length>5 && $('frameRate').textContent.includes('FPS') && Number($('framePosition').textContent.split('/')[0])===Math.floor(fps()*movie.currentTime+.001)"
  )
  await click('[popovertarget=clipMenu]')
  await expect(
    'title dropdown shows the current full path',
    visible('#clipMenu') + " && document.querySelector('.clipPath').textContent===current().path"
  )
  await key('Escape')
  await expect(
    'Escape only closes the top menu',
    "mode==='player'&&!document.querySelector(':popover-open')"
  )
  await click('[popovertarget=viewMenu]')
  await expect('view options open inside window', visible('#viewMenu'))
  await snap('options')
  await click('#viewMenu [data-act=seconds]')
  await expect(
    'elapsed-time scale preserves paused position',
    "$('ruler').textContent.includes('00:00') && movie.paused && Math.abs(movie.currentTime-3.5)<.01"
  )
  await click('.frameReadout')
  await expect('frame scale returns', "!$('ruler').textContent.includes(':') && timeScale==='frames'")
  await click('[popovertarget=playMenu]')
  await expect('playback menu stays above the transport', visible('#playMenu'))
  await click('#playMenu [data-act=goto]')
  await expect('jump from menu opens the time dialog', "$('modal').open&&!!$('gotoInput')")
  await key('Escape')
  await click('[data-act=detailTab][data-key=Folder]')
  await expect(
    'folder panel matches file',
    "document.querySelector('.fileFields').offsetWidth>0&&document.querySelector('.videoFields').offsetWidth===0&&document.querySelector('.fileFields .location').textContent===current().path"
  )
  await click('[data-act=detailTab][data-key=Film]')
  await expect(
    'video details switch without loading another clip',
    "document.querySelector('.fileFields').offsetWidth===0 && document.querySelector('.videoFields').offsetWidth>0 && movie.paused"
  )
  await click('[data-act=detailTab][data-key=Info]')
  await click('#side [data-act=side]')
  await click('#inspector [data-act=info]')
  await expect(
    'both panes collapse and the picture fills the area',
    "$('screen').clientWidth===innerWidth && $('sideHandle').hidden && $('inspectorHandle').hidden"
  )
  await move({ x: 250, y: 100 })
  await snap('wide')
  await click('#bar [data-act=side]')
  await click('#bar [data-act=info]')
  await expect(
    'panes reopen at player defaults',
    "$('side').offsetWidth===228 && $('inspector').offsetWidth===226"
  )
  await click('[data-act=magnify]')
  await drag('#screen', 65)
  await expect(
    'zoom and drag without starting playback',
    "movie.paused&&movie.style.transform.includes('scale(2)') && !movie.style.transform.includes('translate(0px, 0px)')"
  )
  await click('[data-act=fit]')
  await expect(
    'restore fit removes the transform',
    '!movie.style.transform && movie.paused && !viewport.panning()'
  )
  await click('[popovertarget=workspaceMenu]')
  await expect(
    'workspace menu offers library, duplicate and storage pages',
    visible('#workspaceMenu') +
      " && document.querySelectorAll('#workspaceMenu [data-act=mode]').length===3"
  )
  await key('Escape')
  await move({ x: 300, y: 120 })
}
async function continuous({ js, click, until, expect }) {
  await expect(
    'continuous playback starts off',
    "!continuous && document.querySelector('[data-act=continuous]').getAttribute('aria-checked')==='false'"
  )
  await click('[data-act=continuous]')
  await js('seek(mediaLength()-.20);resume()')
  await until('playerId===playerQueue[1]&&movie.currentTime>.05&&movie.readyState>=2')
  await expect(
    'auto advances to second item',
    "continuous && document.querySelector('.qrow.on').dataset.key===playerId && current().id===playerQueue[1]"
  )
  await js('seek(mediaLength()-.20);resume()')
  await until('movie.ended')
  await expect('end of queue stops without wrapping', 'playerId===playerQueue[1]&&movie.paused')
  await click('[data-act=continuous]')
  await click('#deck [data-act=prev]')
  await until('playerId===playerQueue[0]&&movie.currentTime>.05')
}
async function longReadouts({ js, expect }) {
  // Test long-duration text with no large file on disk, then restore the real values.
  await js(`$('tc').textContent='13:31:08';$('end').textContent='18:59:59';
    $('frameRate').textContent='59.94 FPS';$('framePosition').textContent='2901682 / 4104000';$('speed').value=1.25`)
  await expect('hour and seven-digit frame readouts fit', controlsFit)
  await js('controls();paint();drawRuler()')
}
module.exports = { controlsFit, inspect, continuous, longReadouts }
