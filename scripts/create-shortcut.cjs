#!/usr/bin/env node
// Creates a desktop shortcut that launches TXTUR_MKR with the local Electron.
// Windows: .lnk  ·  macOS: TXTUR_MKR.app launcher  ·  Linux: .desktop file
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const name = 'TXTUR_MKR';
const electronPath = require(path.join(appDir, 'node_modules', 'electron'));

function desktopDir() {
  if (process.platform === 'win32') {
    try {
      // Handles Desktop folders redirected to OneDrive.
      return execFileSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetFolderPath('Desktop')"], { encoding: 'utf8' }).trim();
    } catch { /* fall through */ }
  }
  if (process.platform === 'linux') {
    try { return execFileSync('xdg-user-dir', ['DESKTOP'], { encoding: 'utf8' }).trim(); } catch { /* fall through */ }
  }
  return path.join(os.homedir(), 'Desktop');
}

const desk = desktopDir();
fs.mkdirSync(desk, { recursive: true });

if (process.platform === 'win32') {
  const lnk = path.join(desk, `${name}.lnk`);
  const icon = path.join(appDir, 'build', 'icon.ico');
  const ps = [
    '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:TX_LNK)',
    '$s.TargetPath = $env:TX_TARGET',
    '$s.Arguments = \'"\' + $env:TX_APP + \'"\'',
    '$s.WorkingDirectory = $env:TX_APP',
    '$s.IconLocation = $env:TX_ICON',
    "$s.Description = 'TXTUR_MKR surface texturing'",
    '$s.Save()',
  ].join('; ');
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
    env: { ...process.env, TX_LNK: lnk, TX_TARGET: electronPath, TX_APP: appDir, TX_ICON: fs.existsSync(icon) ? icon : electronPath },
    stdio: 'inherit',
  });
  console.log('Created', lnk);
} else if (process.platform === 'darwin') {
  const appPath = path.join(desk, `${name}.app`);
  const macos = path.join(appPath, 'Contents', 'MacOS');
  const res = path.join(appPath, 'Contents', 'Resources');
  fs.mkdirSync(macos, { recursive: true });
  fs.mkdirSync(res, { recursive: true });
  const launcher = path.join(macos, name);
  fs.writeFileSync(launcher, `#!/bin/sh\nexec "${electronPath}" "${appDir}"\n`);
  fs.chmodSync(launcher, 0o755);
  const icns = path.join(appDir, 'build', 'icon.icns');
  if (fs.existsSync(icns)) fs.copyFileSync(icns, path.join(res, 'icon.icns'));
  fs.writeFileSync(path.join(appPath, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>${name}</string>
  <key>CFBundleExecutable</key><string>${name}</string>
  <key>CFBundleIdentifier</key><string>com.txturmkr.launcher</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
`);
  console.log('Created', appPath);
} else {
  const file = path.join(desk, `${name}.desktop`);
  fs.writeFileSync(file, `[Desktop Entry]
Type=Application
Name=${name}
Comment=Surface texturing for STL models
Exec="${electronPath}" "${appDir}"
Path=${appDir}
Icon=${path.join(appDir, 'build', 'icon.png')}
Terminal=false
Categories=Graphics;3DGraphics;
`);
  fs.chmodSync(file, 0o755);
  try { execFileSync('gio', ['set', file, 'metadata::trusted', 'true']); } catch { /* optional */ }
  console.log('Created', file);
}
