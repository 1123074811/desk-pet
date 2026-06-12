import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  protocol,
  net,
  nativeImage,
  screen,
  globalShortcut
} from 'electron'
import { join, extname, basename } from 'path'
import { pathToFileURL } from 'url'
import { promises as fsp } from 'fs'
import Store from 'electron-store'

interface Track {
  path: string
  title: string
  artist: string
  duration: number
}

const store = new Store<{
  windowPos?: [number, number]
  volume?: number
  playlist?: Track[]
  currentIndex?: number
}>()

let win: BrowserWindow | null = null
let tray: Tray | null = null
let isPlaying = false

const WIN_W = 360
const WIN_H = 640

// media:// 协议用于在渲染进程安全加载本地音频文件
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { secure: true, stream: true, bypassCSP: true, supportFetchAPI: true }
  }
])

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

function defaultPosition(): [number, number] {
  const { workArea } = screen.getPrimaryDisplay()
  return [workArea.x + workArea.width - WIN_W - 24, workArea.y + workArea.height - WIN_H]
}

function clampToScreen(pos: [number, number]): [number, number] {
  const displays = screen.getAllDisplays()
  const visible = displays.some((d) => {
    const a = d.workArea
    return (
      pos[0] + WIN_W > a.x + 40 &&
      pos[0] < a.x + a.width - 40 &&
      pos[1] + WIN_H > a.y + 40 &&
      pos[1] < a.y + a.height
    )
  })
  return visible ? pos : defaultPosition()
}

function createWindow(): void {
  const pos = clampToScreen(store.get('windowPos') ?? defaultPosition())

  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: pos[0],
    y: pos[1],
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      backgroundThrottling: false
    }
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  // 默认全穿透，由渲染进程根据命中检测动态切换
  win.setIgnoreMouseEvents(true, { forward: true })

  // 渲染进程 console 转发到终端，便于诊断
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) console.log(`[renderer] ${message}`)
  })

  win.once('ready-to-show', () => win?.show())

  // 开发诊断：PET_MUSICTEST=1 时自动播放测试音频，验证频谱分析与歌词
  if (process.env.PET_MUSICTEST) {
    setTimeout(() => sendPlayerCmd('toggle'), 5000)
    setTimeout(async () => {
      if (!win) return
      const diag = await win.webContents.executeJavaScript(
        `JSON.stringify({levels: window.__lastLevels || null,` +
          `lyric: document.getElementById('lyric').textContent,` +
          `paused: document.querySelector('audio') ? 'n/a' : 'no-el'})`
      )
      console.log('[musictest]', diag)
      const img = await win.webContents.capturePage()
      await fsp.writeFile(join(app.getAppPath(), 'shot.png'), img.toPNG())
      console.log('shot saved')
    }, 10000)
  }

  // 开发诊断：PET_AUDIOTEST=1 时测试 media 协议音频播放
  if (process.env.PET_AUDIOTEST) {
    setTimeout(async () => {
      const testFile = join(app.getAppPath(), 'test-assets', 'test.wav')
      const url = 'media://local/' + encodeURIComponent(testFile)
      const result = await win?.webContents.executeJavaScript(
        `new Promise(res=>{const a=new Audio(${JSON.stringify(url)});` +
          `a.onerror=()=>res('error:'+(a.error&&a.error.code));` +
          `a.play().then(()=>res('playing duration-check:'+a.readyState)).catch(e=>res('playfail:'+e.message))})`
      )
      console.log('[audiotest]', result)
    }, 5000)
  }

  // 开发诊断：PET_SHOT=1 时启动数秒后把窗口内容截图存盘
  if (process.env.PET_SHOT) {
    setTimeout(async () => {
      if (!win) return
      if (process.env.PET_SHOT === 'panel') {
        const diag = await win.webContents.executeJavaScript(
          `(()=>{const p=document.getElementById('panel');if(!p)return 'no panel';` +
            `p.classList.remove('hidden');const cs=getComputedStyle(p);` +
            `return 'display='+cs.display+' rect='+JSON.stringify(p.getBoundingClientRect())})()`
        )
        console.log('[paneldiag]', diag)
        await new Promise((r) => setTimeout(r, 300))
      }
      const img = await win.webContents.capturePage()
      await fsp.writeFile(join(app.getAppPath(), 'shot.png'), img.toPNG())
      console.log('shot saved')
    }, 6000)
  }
  win.on('closed', () => {
    win = null
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function sendPlayerCmd(type: string): void {
  win?.webContents.send('player:cmd', { type })
}

function buildTrayMenu(): Menu {
  return Menu.buildFromTemplate([
    {
      label: win?.isVisible() ? '隐藏宠物' : '显示宠物',
      click: () => {
        if (!win) return
        if (win.isVisible()) win.hide()
        else win.show()
        tray?.setContextMenu(buildTrayMenu())
      }
    },
    { type: 'separator' },
    { label: isPlaying ? '暂停' : '播放', click: () => sendPlayerCmd('toggle') },
    { label: '上一首', click: () => sendPlayerCmd('prev') },
    { label: '下一首', click: () => sendPlayerCmd('next') },
    { label: '打开播放面板', click: () => sendPlayerCmd('panel') },
    { type: 'separator' },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked })
      }
    },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ])
}

function createTray(): void {
  const icon = nativeImage.createFromPath(join(__dirname, '../../resources/tray.png'))
  tray = new Tray(icon)
  tray.setToolTip('桌宠音乐播放器')
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', () => {
    if (!win) return
    if (win.isVisible()) win.hide()
    else win.show()
    tray?.setContextMenu(buildTrayMenu())
  })
}

const AUDIO_EXTS = new Set(['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac'])

async function scanAudioFiles(dir: string, depth = 0): Promise<string[]> {
  if (depth > 4) return []
  const result: string[] = []
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const e of entries) {
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      result.push(...(await scanAudioFiles(full, depth + 1)))
    } else if (AUDIO_EXTS.has(extname(e.name).toLowerCase())) {
      result.push(full)
    }
  }
  return result
}

async function parseTrack(file: string): Promise<Track> {
  const fallback: Track = {
    path: file,
    title: basename(file, extname(file)),
    artist: '',
    duration: 0
  }
  try {
    const mm = await import('music-metadata')
    const meta = await mm.parseFile(file, { duration: false, skipCovers: true })
    return {
      path: file,
      title: meta.common.title || fallback.title,
      artist: meta.common.artist || '',
      duration: meta.format.duration || 0
    }
  } catch {
    return fallback
  }
}

function registerIpc(): void {
  ipcMain.handle('win:getPosition', () => win?.getPosition() ?? [0, 0])

  ipcMain.on('win:move', (_e, x: number, y: number) => {
    win?.setPosition(Math.round(x), Math.round(y))
  })

  ipcMain.on('win:saveAndEndDrag', () => {
    if (win) store.set('windowPos', win.getPosition() as [number, number])
  })

  ipcMain.on('win:setPassthrough', (_e, ignore: boolean) => {
    win?.setIgnoreMouseEvents(ignore, { forward: true })
  })

  ipcMain.handle('dialog:importFolder', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: '选择音乐文件夹',
      properties: ['openDirectory']
    })
    if (r.canceled || r.filePaths.length === 0) return null
    const files = await scanAudioFiles(r.filePaths[0])
    files.sort()
    const tracks: Track[] = []
    for (const f of files) {
      tracks.push(await parseTrack(f))
    }
    return tracks
  })

  ipcMain.handle('track:cover', async (_e, file: string) => {
    try {
      const mm = await import('music-metadata')
      const meta = await mm.parseFile(file, { skipCovers: false })
      const pic = meta.common.picture?.[0]
      if (!pic) return null
      return `data:${pic.format};base64,${Buffer.from(pic.data).toString('base64')}`
    } catch {
      return null
    }
  })

  ipcMain.handle('store:get', (_e, key: string) => store.get(key))
  ipcMain.on('store:set', (_e, key: string, value: unknown) => {
    if (value === undefined) store.delete(key as never)
    else store.set(key, value)
  })

  ipcMain.on('player:state', (_e, state: { playing: boolean; title?: string }) => {
    isPlaying = state.playing
    tray?.setToolTip(state.title ? `桌宠音乐播放器 - ${state.title}` : '桌宠音乐播放器')
    tray?.setContextMenu(buildTrayMenu())
  })

  // 读取与音频同名的 .lrc 歌词文件，返回原始字节（编码在渲染进程识别）
  ipcMain.handle('lyrics:load', async (_e, audioPath: string) => {
    const lrc = audioPath.replace(/\.[^.]+$/, '.lrc')
    try {
      const buf = await fsp.readFile(lrc)
      return new Uint8Array(buf)
    } catch {
      return null
    }
  })

  ipcMain.on('app:quit', () => app.quit())
}

function registerShortcuts(): void {
  const bindings: [string, string][] = [
    ['CommandOrControl+Alt+P', 'toggle'],
    ['CommandOrControl+Alt+Left', 'prev'],
    ['CommandOrControl+Alt+Right', 'next'],
    ['MediaPlayPause', 'toggle'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaNextTrack', 'next']
  ]
  for (const [accel, cmd] of bindings) {
    try {
      globalShortcut.register(accel, () => sendPlayerCmd(cmd))
    } catch {
      // 被其他程序占用时跳过
    }
  }
  globalShortcut.register('CommandOrControl+Alt+H', () => {
    if (!win) return
    if (win.isVisible()) win.hide()
    else win.show()
    tray?.setContextMenu(buildTrayMenu())
  })
}

app.whenReady().then(() => {
  // CORS 头是必须的：缺少它时 Web Audio 的 MediaElementSource 会被视为
  // 跨域污染源，AnalyserNode 只能读到静音数据；Range 转发用于进度拖动
  protocol.handle('media', async (request) => {
    const filePath = decodeURIComponent(request.url.slice('media://local/'.length))
    const headers: Record<string, string> = {}
    const range = request.headers.get('range')
    if (range) headers['range'] = range
    const res = await net.fetch(pathToFileURL(filePath).toString(), { headers })
    const h = new Headers(res.headers)
    h.set('Access-Control-Allow-Origin', '*')
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
  })

  if (process.env.PET_MUSICTEST) {
    const t = join(app.getAppPath(), 'test-assets', 'test.wav')
    store.set('playlist', [{ path: t, title: '测试音轨', artist: 'diag', duration: 10 }])
    store.set('currentIndex', 0)
  }

  registerIpc()
  createWindow()
  createTray()
  registerShortcuts()

  app.on('second-instance', () => {
    win?.show()
  })
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  app.quit()
})
