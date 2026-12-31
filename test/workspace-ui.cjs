// Exercise the same visible controls a user reaches from the library.
const frameFits = `(()=>{
  const top=document.querySelector('header').getBoundingClientRect()
  const bar=$('bar').getBoundingClientRect()
  const left=$('side').getBoundingClientRect()
  const right=$('inspector').getBoundingClientRect()
  return top.height===36 && top.bottom===bar.top && bar.width===innerWidth && bar.height===32
    && left.top===bar.bottom && right.top===bar.bottom && left.width===228 && right.width===226
    && $('global').querySelector('[popovertarget=viewMenu]')!==null
    && $('bar').contains($('q')) && $('bar').scrollWidth<=innerWidth
})()`
async function inspect({ click, key, wc, expect, until, snap }) {
  await expect('library uses the common window frame and panes', frameFits)
  await click('#folderQuery')
  await wc.insertText('Final Cut')
  await expect(
    'folder search reaches nested folders without filtering clips',
    "document.querySelectorAll('.folderMatch').length===1 && $('q').value==='' && filtered.length===db.items.length"
  )
  await key('Down')
  await expect(
    'folder results accept keyboard navigation',
    "document.activeElement.classList.contains('folderMatch')"
  )
  await key('Return')
  await expect(
    'opening a nested result reveals its parents and updates the workspace',
    "filter.folder.endsWith('/Final Cut') && filtered.length===5 && $('folderQuery').value==='' && document.querySelector('.dir.on .navrow').dataset.key===filter.folder && $('workspaceTitle').textContent.includes('Final Cut')"
  )
  await snap('nested')
  await click('[data-act=navTab][data-key=smart]')
  await click('#navigation [data-act=saveSmart]')
  await wc.insertText('归档素材')
  await key('Return')
  await until("!!smartId && !$('modal').open")
  await click('#bar [data-act=dropScope]')
  await expect(
    'clear saved scope returns to the full library',
    '!smartId&&filtered.length===db.items.length'
  )
  await click('#navigation [data-act=smart]')
  await expect(
    'saved folder restores exact directory and window title',
    "filtered.length===5 && $('workspaceTitle').textContent.includes('归档素材')"
  )
  await snap('smart')
  await click('[data-act=navTab][data-key=browse]')
  await click('#side [data-act=scope][data-key=all]')
  await click('[popovertarget=viewMenu]')
  await key('Down')
  await expect(
    'view menu supports keyboard navigation',
    "document.activeElement.matches('#viewMenu [data-act=side]')"
  )
  await key('Down')
  await key('Down')
  await expect(
    'third view option is the grid caption toggle',
    "document.activeElement.matches('#viewMenu [data-act=showSpecs]')"
  )
  await key('Return')
  await expect(
    'compact captions hide optional fields',
    "!document.querySelector('.card .identity small') && localStorage.showSpecs==='false'"
  )
  await click('[popovertarget=viewMenu]')
  await click('#viewMenu [data-act=showSize]')
  await expect(
    'size-only captions use the actual clip size',
    "document.querySelector('.card .identity small').textContent===bytes(filtered[0].size)"
  )
  await click('[popovertarget=viewMenu]')
  await click('#viewMenu [data-act=showSpecs]')
  await click('[popovertarget=viewMenu]')
  await expect(
    'view options expose the persisted grid preferences',
    "document.querySelectorAll('#viewMenu [aria-pressed=true]').length===4 && document.querySelector('.card .identity small').textContent.includes('fps')"
  )
  await snap('viewOptions')
  await click('#viewMenu [data-act=showSize]')
  await click('#side [data-act=side]')
  await click('#inspector [data-act=info]')
  await expect(
    'both panes can be collapsed in the library',
    "$('center').clientWidth===innerWidth && $('sideHandle').hidden && $('inspectorHandle').hidden && localStorage.side==='false'"
  )
  await click('#bar [data-act=side]')
  await click('#bar [data-act=info]')
  await expect('reopening panes restores identical geometry', frameFits)
  await click('#inspector [data-act=detailTab][data-key=Film]')
  await click('.card .clipPlay', 1)
  await until('mode==="player" && movie.currentTime>0 && !movie.paused')
  await expect(
    'direct playback preserves the chosen information tab and the same window layout',
    frameFits +
      " && playerId===filtered[1].id && document.querySelector('.inspect').dataset.tab==='Film' && !document.querySelector('.fileFields').offsetWidth"
  )
  await key('Escape')
  await until("mode==='library'")
  await expect(
    'return from playback preserves clip focus and marks only the viewed clip',
    "active===filtered[1].id && document.querySelectorAll('.card .clipPlay.seen').length===1 && document.querySelector('.card.selected .clipPlay.seen').dataset.key===active && document.querySelector('.inspect').dataset.tab==='Film'"
  )
  await click('#inspector [data-act=detailTab][data-key=Info]')
  await click('.card .identity', 0)
  await click('#global [data-act=help]')
  await expect('keyboard reference uses the shared dialog', "$('modal').open && !!$('modalTitle')")
  await snap('help')
  await key('Escape')
}
module.exports = { inspect, frameFits }
