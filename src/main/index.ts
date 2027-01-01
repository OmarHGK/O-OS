import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS, type ShellViewName } from '../shared/ipc-types';
import { DEFAULT_SETTINGS } from '../shared/settings-schema';

let mainWindow: BrowserWindow | null = null;

function getRendererUrl(view: ShellViewName): string {
  const devUrl = process.env.O_OS_DEV_URL;
  if (devUrl) {
    return `${devUrl}?view=${encodeURIComponent(view)}`;
  }
  const indexHtml = path.resolve(__dirname, '../../dist/index.html');
  return `file://${indexHtml}?view=${encodeURIComponent(view)}`;
}

function createPlaceholderMenuBarWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.resolve(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  void win.loadURL(getRendererUrl('menubar'));
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
    }
  });

  void app.whenReady().then(() => {
    ipcMain.handle(IPC_CHANNELS.SHELL_GET_SETTINGS, () => DEFAULT_SETTINGS);
    mainWindow = createPlaceholderMenuBarWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
