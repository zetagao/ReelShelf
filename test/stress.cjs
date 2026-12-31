// Rendering and navigation check. Synthetic records never leave the renderer.
module.exports = async ({ win, js, wait, until, snap, click, move, act, key, wc, expect, tab }) => {
  win.setSize(1440, 900)
  await wait(200)
  await until('!!thumbs.size&&!thumbBusy')
  const timing = await js(`(()=>{
    const sample=db.items.find(x=>thumbs.has(x.stamp)),root=db.roots[0]
    const items=Array.from({length:20000},(_,i)=>{
      const name='clip'+String(i).padStart(5,'0')+'.mp4',folder=root+'/day'+(i%100)
      return {...sample,name,folder,path:folder+'/'+name,mtime:i,id:'demo'+i,tags:[]}
    })
    const start=performance.now()
    receive('library',{...db,items,groups:[],smart:[]})
    return Math.round(performance.now()-start)
  })()`)
  console.log('20k renderer update, ms:', timing)
  await expect(
    '20k virtual grid',
    "filtered.length===20000&&document.querySelectorAll('.card').length<125&&document.querySelectorAll('.card').length>1"
  )
  await js("$('content').scrollTop=$('content').scrollHeight")
  await until("!!document.querySelector('.card[data-id=demo0]')")
  await click('.card[data-id=demo0] .identity')
  await act('list')
  await expect(
    '20k last item remains selected and visible in list',
    "active==='demo0'&&!!document.querySelector('.listrow.selected')&&document.querySelectorAll('.listrow').length<100"
  )
  await key('Up', ['shift'])
  await expect(
    'two final clips selected by keyboard',
    "chosen.size===2&&chosen.has('demo0')&&chosen.has('demo1')"
  )
  await key('Escape')
  await click('#q')
  await wc.insertText('clip10453')
  await until('filtered.length===1')
  await expect(
    '20k single result scrolls into view',
    "active==='demo10453'&&!!document.querySelector('.listrow.selected')&&$('content').scrollTop===0"
  )
  await click('#clearSearch')
  await tab('storage')
  await expect(
    '20k accurate distribution',
    "document.querySelectorAll('.srow').length===100&&folderIndex.nodes.get(db.roots[0]).count===20000"
  )
  await js(`(()=>{
    const root=db.roots[0]
    const items=db.items.map((x,i)=>({...x,folder:root+'/day'+(i%320),size:100}))
    const groups=Array.from({length:10000},(_,i)=>['demo'+(i*2),'demo'+(i*2+1)])
    receive('library',{...db,items,groups,checked:Date.now()})
  })()`)
  await expect(
    'large folder report only mounts in-view rows',
    "!!$('reportArea')&&document.querySelectorAll('.srow').length<40&&folderIndex.direct.length===320"
  )
  await js("$('content').scrollTop=$('content').scrollHeight")
  await until(
    "document.querySelectorAll('.srow').length>0&&[...document.querySelectorAll('.srow')].at(-1).dataset.key===folderIndex.direct.at(-1).p"
  )
  await tab('duplicates')
  await expect(
    '10k complete groups stay navigable and render visible entries only',
    "displayedRows.length===20000&&displayedGroups.length===10000&&document.querySelectorAll('.duplicate').length<12"
  )
  await js("$('content').scrollTop=$('content').scrollHeight")
  await until("!!document.querySelector('article[data-id=demo19999]')")
  await click('article[data-id=demo19998] .identity')
  await click('article[data-id=demo19999] .identity', 0, ['shift'])
  await expect(
    'selection is the last duplicate pair only',
    "chosen.size===2&&operationIds().join(',')==='demo19998,demo19999'"
  )
  await key('Escape')
  await js("selectActive('demo0');revealFocus()")
  await until("!!document.querySelector('article.selected[data-id=demo0]')")
  await key('A', [process.platform === 'darwin' ? 'meta' : 'control'])
  await expect(
    'select all includes every matching group, not just mounted rows',
    'chosen.size===20000&&operationIds().length===20000'
  )
  await key('Escape')
  await js("receive('library',{...db,groups:[db.items.map(x=>x.id)]})")
  await js("$('content').scrollTop=$('content').scrollHeight")
  await until("!!document.querySelector('article[data-id=demo19999]')")
  await expect(
    'one very long group also windows its rows',
    "displayedRows.length===20000&&document.querySelectorAll('.duplicate article').length<30"
  )
  await js("selectActive('demo10888');revealFocus()")
  await until("!!document.querySelector('article.selected[data-id=demo10888]')")
  await expect(
    'focus in distant group scrolls into view',
    "(()=>{const e=document.querySelector('article.selected').getBoundingClientRect(),c=$('content').getBoundingClientRect();return e.top>=c.top&&e.bottom<=c.bottom})()"
  )
}
