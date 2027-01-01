'use strict';

const { app, BrowserWindow, shell, dialog, ipcMain, session, nativeImage, Tray, Menu, globalShortcut, screen } = require('electron');
const path = require('path');
const http = require('http');
const net = require('net');
const fsSync = require('fs');
const { getDiscordRPC } = require('./electron-discord-rpc.cjs');

// Load environment variables from .env if present
try {
  const dotenv = require('dotenv');
  const fs = require('fs');
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  } else {
    const parentEnvPath = path.join(__dirname, '..', '.env');
    if (fs.existsSync(parentEnvPath)) {
      dotenv.config({ path: parentEnvPath });
    }
  }
} catch (err) {
  console.warn("dotenv could not be loaded in electron-main:", err);
}


let mainWindow = null;
let serverPort = 3000;
let tray = null;
let rebuildTrayMenuFn = null;
let isQuitting = false;
let minimizeToTray = true;

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function isPointVisibleOnAnyDisplay(x, y, width, height) {
  try {
    const displays = screen.getAllDisplays();
    return displays.some(({ workArea }) => (
      x < workArea.x + workArea.width - 80 &&
      x + width > workArea.x + 80 &&
      y >= workArea.y - 20 &&
      y < workArea.y + workArea.height - 80
    ));
  } catch {
    return true;
  }
}

function loadWindowState() {
  try {
    const file = getWindowStatePath();
    if (fsSync.existsSync(file)) {
      const parsed = JSON.parse(fsSync.readFileSync(file, 'utf8'));
      const width = typeof parsed.width === 'number' && parsed.width >= 900 ? parsed.width : 1280;
      const height = typeof parsed.height === 'number' && parsed.height >= 600 ? parsed.height : 800;
      const hasCoords = typeof parsed.x === 'number' && typeof parsed.y === 'number';
      const coordsValid = hasCoords && isPointVisibleOnAnyDisplay(parsed.x, parsed.y, width, height);
      return {
        width,
        height,
        x: coordsValid ? parsed.x : undefined,
        y: coordsValid ? parsed.y : undefined,
        isMaximized: Boolean(parsed.isMaximized),
        minimizeToTray: parsed.minimizeToTray !== false,
      };
    }
  } catch (err) {
    console.warn('[WindowState] Failed to load state:', err.message);
  }
  return { width: 1280, height: 800, isMaximized: false, minimizeToTray: true };
}

let saveStateTimer = null;
function scheduleSaveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (saveStateTimer) clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => {
    try {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const isMaximized = mainWindow.isMaximized();
      const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
      fsSync.writeFileSync(getWindowStatePath(), JSON.stringify({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        isMaximized,
        minimizeToTray,
      }));
    } catch (err) {
      console.warn('[WindowState] Failed to save state:', err.message);
    }
  }, 400);
}

function setupSystemTray() {
  if (tray) return;
  try {
    const iconPath = path.join(__dirname, 'icon.png');
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('AeroMusic');

    const rebuildTrayMenu = () => {
      const contextMenu = Menu.buildFromTemplate([
        {
          label: 'Show AeroMusic',
          click: () => {
            if (mainWindow) {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.show();
              mainWindow.focus();
            }
          }
        },
        { type: 'separator' },
        {
          label: currentThumbarState.isPlaying ? 'Pause' : 'Play',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('thumbar-action', currentThumbarState.isPlaying ? 'pause' : 'play');
            }
          }
        },
        {
          label: 'Next Track',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('thumbar-action', 'next');
            }
          }
        },
        {
          label: 'Previous Track',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('thumbar-action', 'prev');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Minimize to Tray on Close',
          type: 'checkbox',
          checked: minimizeToTray,
          click: (item) => {
            minimizeToTray = Boolean(item.checked);
            scheduleSaveWindowState();
          }
        },
        { type: 'separator' },
        {
          label: 'Quit AeroMusic',
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]);
      tray.setContextMenu(contextMenu);
    };

    rebuildTrayMenuFn = rebuildTrayMenu;
    rebuildTrayMenu();
    tray.on('click', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    tray.on('right-click', rebuildTrayMenu);
  } catch (err) {
    console.warn('[Tray] Could not initialize system tray:', err.message);
  }
}

function registerGlobalMediaKeys() {
  try {
    globalShortcut.register('MediaPlayPause', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('thumbar-action', currentThumbarState.isPlaying ? 'pause' : 'play');
      }
    });
    globalShortcut.register('MediaNextTrack', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('thumbar-action', 'next');
      }
    });
    globalShortcut.register('MediaPreviousTrack', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('thumbar-action', 'prev');
      }
    });
  } catch (err) {
    console.warn('[MediaKeys] Failed to register global media keys:', err.message);
  }
}

// Resolve aero-music.app to 127.0.0.1 inside Electron's network stack (bypasses YouTube domain blocks offline)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP aero-music.app 127.0.0.1');

// Ensure only a single AeroMusic instance runs; relaunching focuses the existing window
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// ─────────────────────────────────────────────
// Port availability check
// ─────────────────────────────────────────────
function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    server.listen(port, '0.0.0.0');
  });
}

async function findFreePort(startPort) {
  for (let p = startPort; p < startPort + 20; p++) {
    if (await isPortFree(p)) return p;
  }
  throw new Error('No free port found in range ' + startPort + '-' + (startPort + 20));
}

// ─────────────────────────────────────────────
// Poll until the server is accepting connections
// ─────────────────────────────────────────────
function waitForServer(port, maxMs = 15000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + maxMs;
    function attempt() {
      const req = http.get(`http://127.0.0.1:${port}/api/catalog`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() > deadline) {
          reject(new Error('Server did not start within ' + maxMs + 'ms'));
        } else {
          setTimeout(attempt, 200);
        }
      });
      req.end();
    }
    attempt();
  });
}

// ─────────────────────────────────────────────
// Start the bundled Express server in-process
// ─────────────────────────────────────────────
async function startBackend(port) {
  // Inject the port so server.cjs picks it up
  process.env.PORT = String(port);
  process.env.NODE_ENV = 'production';
  process.env.USER_DATA_PATH = path.join(app.getPath('appData'), 'AeroMusic');
  if (process.resourcesPath) {
    process.env.RESOURCES_PATH = process.resourcesPath;
  }

  const serverPath = path.join(__dirname, 'dist-server', 'server.cjs');
  require(serverPath);
}

// ─────────────────────────────────────────────
// Create the Electron window
// ─────────────────────────────────────────────
function createWindow(port) {
  const savedState = loadWindowState();
  minimizeToTray = savedState.minimizeToTray;

  mainWindow = new BrowserWindow({
    width: savedState.width,
    height: savedState.height,
    ...(typeof savedState.x === 'number' && typeof savedState.y === 'number'
      ? { x: savedState.x, y: savedState.y }
      : {}),
    minWidth: 900,
    minHeight: 600,
    title: 'AeroMusic Premium Streamer',
    backgroundColor: '#09090b',
    icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: 'hidden',
    ...(process.platform !== 'darwin' ? {
      titleBarOverlay: {
        color: '#09090b',
        symbolColor: '#d4d4d8',
        height: 38
      }
    } : {
      trafficLightPosition: { x: 16, y: 14 }
    }),
    show: false, // show after content loads to avoid white flash
    webPreferences: {
      preload: path.join(__dirname, 'electron-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      autoplayPolicy: 'no-user-gesture-required',
    }
  });

  // Set standard desktop Chrome User Agent to bypass bot/headless detection blocks while identifying Electron runtime
  mainWindow.webContents.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 AeroMusicElectron/1.0");

  mainWindow.setMenuBarVisibility(false);

  // Open external links in the default browser, not Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  let hasShownWindow = false;
  const showMainWindowOnce = () => {
    if (hasShownWindow || !mainWindow || mainWindow.isDestroyed()) return;
    hasShownWindow = true;
    mainWindow.show();
    mainWindow.focus();
    updateTaskbarThumbnailButtons();
    // Re-apply after Windows DWM finishes registering the taskbar thumbnail button
    setTimeout(() => updateTaskbarThumbnailButtons(), 600);
  };

  mainWindow.on('show', () => updateTaskbarThumbnailButtons());
  mainWindow.on('restore', () => updateTaskbarThumbnailButtons());
  mainWindow.on('focus', () => updateTaskbarThumbnailButtons());
  mainWindow.on('resize', scheduleSaveWindowState);
  mainWindow.on('move', scheduleSaveWindowState);
  mainWindow.on('maximize', scheduleSaveWindowState);
  mainWindow.on('unmaximize', scheduleSaveWindowState);

  mainWindow.on('close', (event) => {
    scheduleSaveWindowState();
    if (!isQuitting && minimizeToTray && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  if (savedState.isMaximized) {
    mainWindow.maximize();
  }

  // Fallback to 127.0.0.1 if the mapped hostname fails to load
  let triedLocalFallback = false;
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL) => {
    if (!triedLocalFallback && errorCode !== -3 && mainWindow && !mainWindow.isDestroyed()) {
      triedLocalFallback = true;
      console.warn('[Electron] Load failed for', validatedURL, 'falling back to 127.0.0.1');
      mainWindow.loadURL(`http://127.0.0.1:${port}`);
    }
  });

  mainWindow.loadURL(`http://aero-music.app:${port}`);

  mainWindow.once('ready-to-show', showMainWindowOnce);
  // Guarantee window becomes visible even if ready-to-show is delayed
  setTimeout(showMainWindowOnce, 3000);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─────────────────────────────────────────────
// Windows Taskbar Thumbnail Toolbar Controls
// ─────────────────────────────────────────────
let currentThumbarState = {
  isPlaying: false,
  hasTrack: false,
  title: '',
  artist: ''
};

const thumbarIconCache = new Map();
function getThumbarIcon(name) {
  if (thumbarIconCache.has(name)) return thumbarIconCache.get(name);
  const filePath = path.join(__dirname, 'assets', 'thumbar', `${name}.png`);
  try {
    const fs = require('fs');
    if (fs.existsSync(filePath)) {
      const buf = fs.readFileSync(filePath);
      const img = nativeImage.createFromBuffer(buf);
      if (img && !img.isEmpty()) {
        const resized = img.resize({ width: 32, height: 32 });
        thumbarIconCache.set(name, resized);
        return resized;
      }
    }
  } catch (err) {
    console.warn(`Failed to load thumbar icon ${name}:`, err.message);
  }
  // Embedded fallback Base64 data URLs
  const base64Map = {
    prev: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAZUlEQVR4nO3VsQoAIAhFUf//f6WxpqChxEKfEO9CW+KhJRHGGHOk2vo8NzNlgFtsKODltUIA6x04YLccBjgtTwdYi9MBnuV/A7yIVIAHAgFYCBjghIACXu6mAKT6M1pnwgCMsa8bcXcHX510iJUAAAAASUVORK5CYII=',
    play: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAXElEQVR4nO3VQQ4AEAxE0d7/vmLJykYoTXSKzL/AvN2IMMaYoZRyCQeEIhogDNID4IgRAArRABDIDsAVsQtwgzwDOD5sAbiNrwCuwxoAMjwDQMflljMKG2eMfVsF0TeDkK7l5F8AAAAASUVORK5CYII=',
    pause: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAMklEQVR4nO3OIQ4AMAgEQf7/X4JsfRXB0cwk505sBEBDZp13k48AAQIECBAgYG8A8LUL6wlsHzD6SZwAAAAASUVORK5CYII=',
    next: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAY0lEQVR4nO2OQQoAIAgE+/9/o2OdvESlgmtQO+BtcKcUQggxUmvrHlcuNMD6EBpgeQoP0J6nBewGUgNWI+kB89i1ABn8N2DlpgScXHiA5kIDLC4kINJ1B3jc8ACPGx5ACHmWAVM7B19EEodAAAAAAElFTkSuQmCC'
  };
  const fallback = nativeImage.createFromDataURL(base64Map[name]).resize({ width: 32, height: 32 });
  thumbarIconCache.set(name, fallback);
  return fallback;
}

function updateTaskbarThumbnailButtons(state) {
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') {
    return;
  }

  if (state) {
    currentThumbarState = { ...currentThumbarState, ...state };
    if (rebuildTrayMenuFn) {
      try { rebuildTrayMenuFn(); } catch (_) {}
    }
  }

  const { isPlaying, hasTrack } = currentThumbarState;

  const prevButton = {
    tooltip: 'Previous Track',
    icon: getThumbarIcon('prev'),
    flags: hasTrack ? [] : ['disabled'],
    click() {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('thumbar-action', 'prev');
      }
    }
  };

  const playPauseButton = {
    tooltip: isPlaying ? 'Pause' : 'Play',
    icon: isPlaying ? getThumbarIcon('pause') : getThumbarIcon('play'),
    flags: hasTrack ? [] : ['disabled'],
    click() {
      if (mainWindow && !mainWindow.isDestroyed()) {
        const nextAction = currentThumbarState.isPlaying ? 'pause' : 'play';
        mainWindow.webContents.send('thumbar-action', nextAction);
        // Optimistically flip state for immediate visual response
        updateTaskbarThumbnailButtons({ isPlaying: !currentThumbarState.isPlaying });
      }
    }
  };

  const nextButton = {
    tooltip: 'Next Track',
    icon: getThumbarIcon('next'),
    flags: hasTrack ? [] : ['disabled'],
    click() {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('thumbar-action', 'next');
      }
    }
  };

  try {
    const ok = mainWindow.setThumbarButtons([prevButton, playPauseButton, nextButton]);
    if (!ok) {
      console.warn('[Thumbar] setThumbarButtons returned false (will retry on show/focus).');
    }
  } catch (err) {
    console.warn('Failed to set taskbar thumbnail buttons:', err);
  }
}

// ─────────────────────────────────────────────
// IPC Handlers
// ─────────────────────────────────────────────
ipcMain.handle('get-server-port', () => {
  return serverPort;
});

ipcMain.handle('get-device-name', () => {
  try {
    return require('os').hostname() || 'AeroMusic Desktop';
  } catch {
    return 'AeroMusic Desktop';
  }
});

ipcMain.on('renderer-ready', () => {
  console.log('Renderer process is ready.');
  updateTaskbarThumbnailButtons();
});

ipcMain.on('update-thumbar-state', (_event, state) => {
  updateTaskbarThumbnailButtons(state);
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      if (state && state.hasTrack && state.isPlaying && state.title) {
        const windowTitle = state.artist ? `${state.title} - ${state.artist}` : state.title;
        mainWindow.setTitle(windowTitle);
      } else {
        mainWindow.setTitle('AeroMusic');
      }
    } catch (err) {
      console.warn('Failed to update window title:', err);
    }
  }
  try {
    const discord = getDiscordRPC();
    discord.updateTrackPlayback(state);
  } catch (err) {
    console.warn('[DiscordRPC] Error updating presence:', err.message);
  }
});

ipcMain.on('update-discord-presence', (_event, state) => {
  try {
    const discord = getDiscordRPC();
    discord.updateTrackPlayback(state);
  } catch (err) {
    console.warn('[DiscordRPC] Error updating presence:', err.message);
  }
});

ipcMain.on('set-discord-client-id', (_event, clientId) => {
  try {
    const discord = getDiscordRPC();
    discord.setClientId(clientId);
  } catch (err) {
    console.warn('[DiscordRPC] Error setting client ID:', err.message);
  }
});

ipcMain.on('set-discord-enabled', (_event, enabled) => {
  try {
    const discord = getDiscordRPC();
    discord.setEnabled(enabled);
  } catch (err) {
    console.warn('[DiscordRPC] Error setting enabled:', err.message);
  }
});


ipcMain.handle('set-always-on-top', (_event, flag) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(Boolean(flag));
    return mainWindow.isAlwaysOnTop();
  }
  return false;
});

ipcMain.handle('get-minimize-to-tray', () => minimizeToTray);

ipcMain.handle('set-minimize-to-tray', (_event, enabled) => {
  minimizeToTray = Boolean(enabled);
  if (rebuildTrayMenuFn) {
    try { rebuildTrayMenuFn(); } catch (_) {}
  }
  scheduleSaveWindowState();
  return minimizeToTray;
});

ipcMain.handle('toggle-devtools', (event, open) => {
  if (mainWindow) {
    if (open) {
      mainWindow.webContents.openDevTools();
    } else {
      mainWindow.webContents.closeDevTools();
    }
  }
});

ipcMain.handle('fetch-url', async (event, url) => {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (res.ok) {
      return await res.text();
    }
  } catch (err) {
    console.warn('Electron main fetch-url error:', err);
  }
  return null;
});

// ─────────────────────────────────────────────
// App lifecycle
// ─────────────────────────────────────────────
app.whenReady().then(async () => {
  try {
    serverPort = await findFreePort(3000);
    const fs = require('fs');
    try {
      const sharedPath = path.join(app.getPath('appData'), 'AeroMusicSharedPort.json');
      fs.writeFileSync(sharedPath, JSON.stringify({ port: serverPort }));
    } catch (e) {
      console.warn("Failed to write shared port file:", e);
    }
    await startBackend(serverPort);
    await waitForServer(serverPort);
    createWindow(serverPort);
    setupSystemTray();
    registerGlobalMediaKeys();
  } catch (err) {
    dialog.showErrorBox(
      'AeroMusic — Startup Error',
      'Failed to start the AeroMusic server:\n\n' + err.message
    );
    app.quit();
  }

  app.on('activate', () => {
    // macOS: re-create window when dock icon is clicked and no windows are open
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(serverPort);
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  try { globalShortcut.unregisterAll(); } catch (_) {}
  try {
    const discord = getDiscordRPC();
    discord.destroy();
  } catch (_) {}
});

app.on('window-all-closed', () => {
  if (!minimizeToTray || isQuitting) {
    app.quit();
  }
});
