const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lolDesktop', {
  isElectron: true,
  toggleFullscreen: () => ipcRenderer.invoke('desktop:toggleFullscreen'),
});
