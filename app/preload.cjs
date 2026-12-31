const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  language: ipcRenderer.sendSync('language'),
  drag: (ids) => ipcRenderer.send('dragFiles', ids),
  paths: (files) => Array.from(files, (f) => webUtils.getPathForFile(f)),
  call: (name, payload) => ipcRenderer.invoke('call', name, payload),
  onUpdate: (fn) => ipcRenderer.on('update', (_, type, data) => fn(type, data))
})
