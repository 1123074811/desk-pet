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
  globalShortcut,
  safeStorage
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
  aiBaseUrl?: string
  aiModel?: string
  aiPersona?: string
  aiKeyEnc?: string
  modelPath?: string
}>()

const DEFAULT_PERSONA =
  '你是一只住在用户桌面上的可爱桌宠，名叫小桌。性格活泼粘人，说话简短俏皮，' +
  '偶尔用颜文字，会关心用户有没有好好休息。回复保持在三句话以内。'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let isPlaying = false

const WIN_W = 360
const WIN_H = 640

// media:// 用于加载本地/远程音频；model:// 是标准协议(支持相对路径解析)，
// 用于从任意目录加载用户自定义 Live2D 模型及其贴图/动作等资源
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: { secure: true, stream: true, bypassCSP: true, supportFetchAPI: true }
  },
  {
    scheme: 'model',
    privileges: { standard: true, secure: true, stream: true, bypassCSP: true, supportFetchAPI: true }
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

  // 开发诊断：PET_STAGE3TEST=1 验证在线音乐 API、AI 配置链路、model:// 协议与新 UI
  if (process.env.PET_STAGE3TEST) {
    setTimeout(async () => {
      if (!win) return
      const r = await win.webContents.executeJavaScript(
        `(async()=>{const out={};` +
          `try{const s=await window.petApi.onlineSearch('稻香');out.search=s?s.length:'null';` +
          `if(s&&s.length){const u=await window.petApi.onlineUrl(s[0].id);out.url=u?u.slice(0,60):null;` +
          `const ly=await window.petApi.onlineLyric(s[0].id);out.lyric=ly?ly.replace(/\\n/g,' ').slice(0,40):null}}` +
          `catch(e){out.search='err:'+e.message}` +
          `const c=await window.petApi.aiChat([{role:'user',content:'hi'}]);out.ai=c.error||'ok';` +
          `document.getElementById('panel').classList.remove('hidden');` +
          `document.querySelector('[data-tab=online]').click();` +
          `document.getElementById('chatbox').classList.remove('hidden');` +
          `return JSON.stringify(out)})()`
      )
      console.log('[stage3test]', r)
      await new Promise((r2) => setTimeout(r2, 500))
      const img = await win.webContents.capturePage()
      await fsp.writeFile(join(app.getAppPath(), 'shot.png'), img.toPNG())
      console.log('shot saved')
    }, 8000)
  }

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
      // 打包后 appPath 在只读 asar 内，支持用 PET_SHOT_FILE 指定输出位置
      const shotPath = process.env.PET_SHOT_FILE || join(app.getAppPath(), 'shot.png')
      await fsp.writeFile(shotPath, img.toPNG())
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

  // ---------- AI 聊天（Key 不出主进程，请求由主进程代理） ----------
  ipcMain.handle('ai:config:get', () => ({
    baseUrl: store.get('aiBaseUrl') ?? 'https://api.deepseek.com/v1',
    model: store.get('aiModel') ?? 'deepseek-chat',
    persona: store.get('aiPersona') ?? DEFAULT_PERSONA,
    hasKey: Boolean(store.get('aiKeyEnc'))
  }))

  ipcMain.handle(
    'ai:config:set',
    (_e, cfg: { baseUrl: string; model: string; persona: string; apiKey?: string }) => {
      store.set('aiBaseUrl', cfg.baseUrl.trim().replace(/\/+$/, ''))
      store.set('aiModel', cfg.model.trim())
      store.set('aiPersona', cfg.persona)
      if (cfg.apiKey) {
        const enc = safeStorage.isEncryptionAvailable()
          ? safeStorage.encryptString(cfg.apiKey).toString('base64')
          : Buffer.from(cfg.apiKey).toString('base64')
        store.set('aiKeyEnc', enc)
      }
      return true
    }
  )

  function getApiKey(): string | null {
    const enc = store.get('aiKeyEnc')
    if (!enc) return null
    const buf = Buffer.from(enc, 'base64')
    try {
      return safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(buf)
        : buf.toString('utf8')
    } catch {
      return buf.toString('utf8')
    }
  }

  ipcMain.handle(
    'ai:chat',
    async (e, messages: { role: string; content: string }[]): Promise<{ error?: string }> => {
      const key = getApiKey()
      if (!key) return { error: '请先在设置中填写 API Key' }
      const baseUrl = store.get('aiBaseUrl') ?? 'https://api.deepseek.com/v1'
      const model = store.get('aiModel') ?? 'deepseek-chat'
      const persona = store.get('aiPersona') ?? DEFAULT_PERSONA
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`
          },
          body: JSON.stringify({
            model,
            stream: true,
            messages: [{ role: 'system', content: persona }, ...messages]
          })
        })
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '')
          return { error: `请求失败 ${res.status}: ${text.slice(0, 200)}` }
        }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            const data = line.trim()
            if (!data.startsWith('data:')) continue
            const payload = data.slice(5).trim()
            if (payload === '[DONE]') continue
            try {
              const delta = JSON.parse(payload).choices?.[0]?.delta?.content
              if (delta) e.sender.send('ai:chunk', delta)
            } catch {
              // 忽略不完整的 JSON 行
            }
          }
        }
        return {}
      } catch (err) {
        return { error: `网络错误: ${(err as Error).message}` }
      }
    }
  )

  // ---------- 在线音乐（直接调用 NeteaseCloudMusicApi 模块函数） ----------
  // 该包的导出是运行时动态生成的 CJS，import() 后真正的函数在 default 上
  type NcmFn = (params: Record<string, unknown>) => Promise<{ body: unknown }>
  async function loadNcm(): Promise<Record<string, NcmFn>> {
    const mod = (await import('NeteaseCloudMusicApi')) as { default?: unknown }
    return (mod.default ?? mod) as Record<string, NcmFn>
  }

  ipcMain.handle('online:search', async (_e, keywords: string) => {
    try {
      const ncm = await loadNcm()
      const res = await ncm.cloudsearch({ keywords, limit: 20 })
      const songs = (res.body as { result?: { songs?: unknown[] } }).result?.songs ?? []
      return (songs as Record<string, unknown>[]).map((s) => ({
        id: s.id as number,
        title: s.name as string,
        artist: ((s.ar as { name: string }[]) ?? []).map((a) => a.name).join('/'),
        duration: ((s.dt as number) ?? 0) / 1000
      }))
    } catch (err) {
      console.error('在线搜索失败', err)
      return null
    }
  })

  ipcMain.handle('online:url', async (_e, id: number) => {
    try {
      const ncm = await loadNcm()
      const res = await ncm.song_url_v1({ id, level: 'standard' })
      const data = (res.body as { data?: { url?: string }[] }).data
      return data?.[0]?.url ?? null
    } catch {
      return null
    }
  })

  ipcMain.handle('online:lyric', async (_e, id: number) => {
    try {
      const ncm = await loadNcm()
      const res = await ncm.lyric({ id })
      return (res.body as { lrc?: { lyric?: string } }).lrc?.lyric ?? null
    } catch {
      return null
    }
  })

  // ---------- Live2D 模型管理 ----------
  ipcMain.handle('model:get', () => store.get('modelPath') ?? null)

  ipcMain.handle('model:choose', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: '选择 Live2D 模型文件 (.model3.json)',
      properties: ['openFile'],
      filters: [{ name: 'Live2D 模型', extensions: ['json'] }]
    })
    if (r.canceled || !r.filePaths.length) return null
    const p = r.filePaths[0]
    if (!p.endsWith('.model3.json')) {
      return { error: '请选择 .model3.json 文件（仅支持 Cubism 3/4 模型）' }
    }
    try {
      const json = JSON.parse(await fsp.readFile(p, 'utf8'))
      if (!json.FileReferences?.Moc) return { error: '不是有效的 Live2D 模型描述文件' }
    } catch {
      return { error: '模型文件解析失败' }
    }
    store.set('modelPath', p)
    return { path: p }
  })

  ipcMain.handle('model:reset', () => {
    store.delete('modelPath')
    return true
  })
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
    const headers: Record<string, string> = {}
    const range = request.headers.get('range')
    if (range) headers['range'] = range

    let target: string
    if (request.url.startsWith('media://remote/')) {
      // 远程音频代理：绕过 CORS 限制，保证频谱分析可用
      target = decodeURIComponent(request.url.slice('media://remote/'.length))
    } else {
      target = pathToFileURL(
        decodeURIComponent(request.url.slice('media://local/'.length))
      ).toString()
    }
    const res = await net.fetch(target, { headers })
    const h = new Headers(res.headers)
    h.set('Access-Control-Allow-Origin', '*')
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
  })

  // model://local/<盘符>/<路径> → 本地文件；标准协议下相对引用自动解析
  protocol.handle('model', async (request) => {
    const u = new URL(request.url)
    const filePath = decodeURIComponent(u.pathname).replace(/^\//, '')
    const res = await net.fetch(pathToFileURL(filePath).toString())
    const h = new Headers(res.headers)
    h.set('Access-Control-Allow-Origin', '*')
    return new Response(res.body, { status: res.status, headers: h })
  })

  if (process.env.PET_MUSICTEST) {
    const t = join(app.getAppPath(), 'test-assets', 'test.wav')
    store.set('playlist', [{ path: t, title: '测试音轨', artist: 'diag', duration: 10 }])
    store.set('currentIndex', 0)
  }
  if (process.env.PET_STAGE3TEST) {
    // 用内置 Haru 的绝对路径走 model:// 协议，验证自定义模型加载链路
    store.set(
      'modelPath',
      join(app.getAppPath(), 'src/renderer/public/models/haru/haru_greeter_t03.model3.json')
    )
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
