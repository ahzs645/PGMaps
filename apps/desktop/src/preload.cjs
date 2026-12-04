'use strict'

const { contextBridge, ipcRenderer } = require('electron')

// No raw ipcRenderer, filesystem, shell, or arbitrary command execution.
contextBridge.exposeInMainWorld('pgmapsDesktop', Object.freeze({
  version: 1,
  getDiagnostics: () => ipcRenderer.invoke('pgmaps:diagnostics'),
}))
