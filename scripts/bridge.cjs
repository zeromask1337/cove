const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  action: name => ipcRenderer.send('action', name),
  listen: callback => ipcRenderer.on('profile', (_,profile) => callback(profile)),
  onCalibration: callback => ipcRenderer.on('calibration', (_,state) => callback(state))
});
