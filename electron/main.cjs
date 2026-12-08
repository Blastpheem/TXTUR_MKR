// Electron entry: opens the built app (dist/) in a desktop window.
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#15171b',
    title: 'TXTUR_MKR',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.removeMenu();
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const index = path.join(__dirname, '..', 'dist', 'index.html');
  if (devUrl) win.loadURL(devUrl);
  else if (fs.existsSync(index)) win.loadFile(index);
  else win.loadURL('data:text/html,<h2 style="font-family:sans-serif">App not built yet. Run <code>npm run build</code> in the TXTUR_MKR folder.</h2>');
  // Open external links in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) win.webContents.toggleDevTools();
  });
}

Menu.setApplicationMenu(null);
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
