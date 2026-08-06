'use strict';
/**
 * Puente IPC. Expone una superficie minima y explicita al renderer.
 * La API key NUNCA cruza este puente: vive solo en el proceso principal.
 *
 * Un solo preload para las DOS ventanas (principal y burbuja): ambas confian
 * por igual en este proceso (misma app, mismo dueño), asi que no hay
 * necesidad de duplicarlo con superficies distintas.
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

  // sesion (compartida entre la ventana principal y la burbuja)
  ensureSession: () => ipcRenderer.invoke('session:ensure'),
  newSession: () => ipcRenderer.invoke('session:new'),

  // chat
  sendMessage: (message) => ipcRenderer.invoke('chat:send', { message }),
  // Igual que sendMessage, pero el main va sintetizando la respuesta por frases
  // y mandandolas por 'voice:chunk' mientras llegan (ver speech-chunker.js).
  sendMessageSpoken: (message) => ipcRenderer.invoke('chat:send-spoken', { message }),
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
  // La burbuja usa esto para reflejar en la ventana principal lo que el señor
  // dijo en manos libres, antes de mandarlo al chat.
  notifyUserMessage: (text) => ipcRenderer.send('chat:user-message', { text }),
  onIncomingUserMessage: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('chat:incoming-user-message', h);
    return () => ipcRenderer.removeListener('chat:incoming-user-message', h);
  },

  // voz
  transcribe: (buffer, mimeType) => ipcRenderer.invoke('voice:stt', { buffer, mimeType }),
  synthesize: (text) => ipcRenderer.invoke('voice:tts', { text }),
  warmUpTts: () => ipcRenderer.invoke('voice:warmup'),

  // Acuses pregrabados de la burbuja: 'wake' -> "Sí, señor.", 'sleep' -> "Es un
  // placer, señor.". Vienen de memoria del proceso principal, no de la GPU.
  getChime: (name) => ipcRenderer.invoke('voice:chime', { name }),
  onChimesReady: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('chimes:ready', h);
    return () => ipcRenderer.removeListener('chimes:ready', h);
  },

  // Fragmentos de voz de una respuesta en curso, en orden de `seq`.
  onVoiceChunk: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('voice:chunk', h);
    return () => ipcRenderer.removeListener('voice:chunk', h);
  },
  onVoiceChunkEnd: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('voice:chunk-end', h);
    return () => ipcRenderer.removeListener('voice:chunk-end', h);
  },
  stopVoice: () => ipcRenderer.send('voice:stop'),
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

  // burbuja
  openBubbleMenu: () => ipcRenderer.send('bubble:context-menu'),
});
