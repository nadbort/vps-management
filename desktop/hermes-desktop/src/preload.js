'use strict';
/**
 * Puente IPC. Expone una superficie minima y explicita al renderer.
 * La API key NUNCA cruza este puente: vive solo en el proceso principal.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hermes', {
  // configuracion
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  fetchKeyFromVps: () => ipcRenderer.invoke('config:fetchKey'),

  // tunel
  startTunnel: () => ipcRenderer.invoke('tunnel:start'),
  stopTunnel: () => ipcRenderer.invoke('tunnel:stop'),
  onTunnelState: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('tunnel:state', h);
    return () => ipcRenderer.removeListener('tunnel:state', h);
  },

  // chat
  createSession: (title) => ipcRenderer.invoke('session:create', { title }),
  sendMessage: (sessionId, message) => ipcRenderer.invoke('chat:send', { sessionId, message }),
  onDelta: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('chat:delta', h);
    return () => ipcRenderer.removeListener('chat:delta', h);
  },
  onTool: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('chat:tool', h);
    return () => ipcRenderer.removeListener('chat:tool', h);
  },

  // voz
  transcribe: (buffer, mimeType) => ipcRenderer.invoke('voice:stt', { buffer, mimeType }),
  synthesize: (text) => ipcRenderer.invoke('voice:tts', { text }),
  warmUpTts: () => ipcRenderer.invoke('voice:warmup'),
  onTtsProvider: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('tts:provider', h);
    return () => ipcRenderer.removeListener('tts:provider', h);
  },
  onKokoroState: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('kokoro:state', h);
    return () => ipcRenderer.removeListener('kokoro:state', h);
  },
});
