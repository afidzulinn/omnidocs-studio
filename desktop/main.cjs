const { app, BrowserWindow, Menu, dialog } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const PORT = process.env.OMNIDOCS_DESKTOP_PORT || '4120';
const BASE_URL = `http://127.0.0.1:${PORT}`;
let serverProcess = null;
let mainWindow = null;

function startEmbeddedServer() {
  const serverEntry = path.resolve(__dirname, '../server/dist/index.js');
  if (!fs.existsSync(serverEntry)) {
    throw new Error('Build OmniDocs Studio first: run "npm run build" in the root directory.');
  }
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: { ...process.env, PORT },
    stdio: 'inherit',
  });
}

async function waitForServer(retries = 40) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Embedded OmniDocs Document Server did not start in time.');
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Local Office File...',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            if (!mainWindow) return;
            const picked = await dialog.showOpenDialog(mainWindow, {
              properties: ['openFile'],
              filters: [
                {
                  name: 'Office Documents',
                  extensions: ['docx', 'xlsx', 'pptx', 'pdf', 'csv', 'md', 'html', 'txt', 'rtf', 'oform'],
                },
              ],
            });
            if (!picked.canceled && picked.filePaths[0]) {
              const filePath = picked.filePaths[0];
              const buf = fs.readFileSync(filePath);
              const form = new FormData();
              form.append('file', new Blob([buf]), path.basename(filePath));
              const res = await fetch(`${BASE_URL}/api/documents/upload`, { method: 'POST', body: form });
              if (res.ok) {
                const { document } = await res.json();
                mainWindow.loadURL(`${BASE_URL}/?docId=${encodeURIComponent(document.id)}`);
              }
            }
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  startEmbeddedServer();
  await waitForServer();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    title: 'OmniDocs Desktop Editors',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  buildMenu();
  await mainWindow.loadURL(BASE_URL);
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverProcess) serverProcess.kill();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverProcess) serverProcess.kill();
});
