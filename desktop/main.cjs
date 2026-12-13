const { app, BrowserWindow, Menu, dialog } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const PORT = process.env.OMNIDOCS_DESKTOP_PORT || '4120';
const BASE_URL = `http://127.0.0.1:${PORT}`;
let serverProcess = null;
let mainWindow = null;
let pendingFilePath = process.argv.find((a) => /\.(docx|xlsx|pptx|pdf|csv|md|html|txt|rtf|oform)$/i.test(a)) || null;
let desktopAuthToken = null;

function resolveServerEntry() {
  const packaged = path.join(process.resourcesPath || '', 'server/dist/index.js');
  if (fs.existsSync(packaged)) return packaged;
  return path.resolve(__dirname, '../server/dist/index.js');
}

function startEmbeddedServer() {
  const serverEntry = resolveServerEntry();
  if (!fs.existsSync(serverEntry)) {
    throw new Error('Build OmniDocs Studio first: run "npm run build" in the root directory.');
  }
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: { ...process.env, PORT },
    stdio: 'inherit',
  });
}

async function ensureDesktopToken() {
  if (desktopAuthToken) return desktopAuthToken;
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@omnidocs.local', password: 'admin123' }),
  });
  if (res.ok) {
    const data = await res.json();
    desktopAuthToken = data.token;
  }
  return desktopAuthToken;
}

async function openLocalFileInStudio(filePath) {
  if (!filePath || !fs.existsSync(filePath) || !mainWindow) return;
  const token = await ensureDesktopToken();
  const buf = fs.readFileSync(filePath);
  const form = new FormData();
  form.append('file', new Blob([buf]), path.basename(filePath));
  const res = await fetch(`${BASE_URL}/api/documents/upload`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (res.ok) {
    const { document } = await res.json();
    const qs = new URLSearchParams({ docId: document.id });
    if (token) qs.set('token', token);
    mainWindow.loadURL(`${BASE_URL}/?${qs.toString()}`);
  }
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
              await openLocalFileInStudio(picked.filePaths[0]);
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
  if (pendingFilePath) {
    await openLocalFileInStudio(pendingFilePath);
    pendingFilePath = null;
  }
}

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow) void openLocalFileInStudio(filePath);
  else pendingFilePath = filePath;
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverProcess) serverProcess.kill();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverProcess) serverProcess.kill();
});
