const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('OmniDocsDesktop', {
  isDesktopApp: true,
  platform: process.platform,
});
