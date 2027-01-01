'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Expose a minimal, safe API to the renderer process
contextBridge.exposeInMainWorld('electronAPI', {
  // Allows the renderer to ask for the current server port if needed
  getServerPort: () => ipcRenderer.invoke('get-server-port'),
  // Returns the OS hostname (e.g. "Gladiator") for AeroConnect device naming
  getDeviceName: () => ipcRenderer.invoke('get-device-name'),
  // Signals that the renderer is ready (optional UX hook)
  rendererReady: () => ipcRenderer.send('renderer-ready'),
  // Toggles the Developer Tools visibility
  toggleDevTools: (open) => ipcRenderer.invoke('toggle-devtools', open),
  // Window & tray preferences
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('set-always-on-top', flag),
  getMinimizeToTray: () => ipcRenderer.invoke('get-minimize-to-tray'),
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('set-minimize-to-tray', enabled),
  // Direct zero-CORS URL fetcher for high-precision YouTube matching
  fetchUrl: (url) => ipcRenderer.invoke('fetch-url', url),
  isElectron: true,
  // Windows Taskbar Thumbnail Toolbar Controls
  updateThumbarState: (state) => ipcRenderer.send('update-thumbar-state', state),
  // Discord Rich Presence Integration
  updateDiscordPresence: (state) => ipcRenderer.send('update-discord-presence', state),
  setDiscordClientId: (clientId) => ipcRenderer.send('set-discord-client-id', clientId),
  setDiscordEnabled: (enabled) => ipcRenderer.send('set-discord-enabled', enabled),
  onThumbarAction: (callback) => {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on('thumbar-action', handler);
    return () => ipcRenderer.removeListener('thumbar-action', handler);
  }
});
contextBridge.exposeInMainWorld('isElectron', true);

