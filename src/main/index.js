import { app, BrowserWindow, Menu } from 'electron'
import { join } from 'node:path'
import { registerIpcHandlers } from './ipc/handlers.js'

// Default UI scale. The whole renderer is zoomed uniformly (text, controls,
// spacing) — one knob, easy to tune. The window is sized so 2× isn't cramped.
const UI_ZOOM = 1.25

// A standard editing context menu (right-click) for the whole app. Electron
// ships none by default, so copy/paste/select-all silently do nothing without
// this. Built from native roles — no extra dependency.
function attachContextMenu(win) {
  win.webContents.on('context-menu', (_e, props) => {
    const { isEditable, selectionText, editFlags } = props
    const hasSelection = !!(selectionText && selectionText.trim())
    const template = []
    if (isEditable) {
      template.push(
        { role: 'cut', enabled: editFlags.canCut },
        { role: 'copy', enabled: editFlags.canCopy },
        { role: 'paste', enabled: editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll' }
      )
    } else {
      template.push(
        { role: 'copy', enabled: hasSelection },
        { type: 'separator' },
        { role: 'selectAll' }
      )
    }
    Menu.buildFromTemplate(template).popup({ window: win })
  })
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1480,
    height: 980,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // preload uses Node-y APIs via the bridge; tighten in M7
      zoomFactor: UI_ZOOM
    }
  })

  win.on('ready-to-show', () => win.show())
  // zoomFactor in webPreferences can be reset by the loaded page; re-assert it.
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(UI_ZOOM))
  attachContextMenu(win)

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  await registerIpcHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
