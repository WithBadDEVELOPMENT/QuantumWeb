const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quantumWindow', {
    minimize: () => ipcRenderer.send('win:minimize'),
    maximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),
    onState: cb => ipcRenderer.on('win:state', (_, maximized) => cb(maximized))
});