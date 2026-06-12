interface Track {
  path: string
  title: string
  artist: string
  duration: number
  /** 网易云歌曲 id，在线曲目专用 */
  id?: number
  online?: boolean
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

function fmt(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export interface MusicSink {
  levels: (bass: number, energy: number, playing: boolean) => void
  beat: (strength: number) => void
}

export interface Player {
  togglePanel: () => void
  hidePanel: () => void
  isPanelVisible: () => boolean
  getPanelRect: () => DOMRect | null
}

interface LyricLine {
  time: number
  text: string
}

function decodeLrc(bytes: Uint8Array): string {
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  // 大量替换字符说明不是 UTF-8，按 GBK 重新解码（国内歌词文件常见）
  if ((utf8.match(/�/g) || []).length > 2) {
    try {
      return new TextDecoder('gbk').decode(bytes)
    } catch {
      return utf8
    }
  }
  return utf8
}

function parseLrc(text: string): LyricLine[] {
  const lines: LyricLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)]
    if (!tags.length) continue
    const content = raw.replace(/\[[^\]]*\]/g, '').trim()
    if (!content) continue
    for (const m of tags) {
      const ms = m[3] ? Number(m[3].padEnd(3, '0')) : 0
      lines.push({ time: Number(m[1]) * 60 + Number(m[2]) + ms / 1000, text: content })
    }
  }
  return lines.sort((a, b) => a.time - b.time)
}

export async function initPlayer(sink: MusicSink): Promise<Player> {
  const api = window.petApi
  const panel = $('#panel'.slice(1))
  const audio = new Audio()
  audio.crossOrigin = 'anonymous'

  let tracks: Track[] = (await api.storeGet<Track[]>('playlist')) ?? []
  let index = (await api.storeGet<number>('currentIndex')) ?? 0
  let seeking = false

  const elTitle = $('track-title')
  const elArtist = $('track-artist')
  const elCover = $('cover')
  const elToggle = $<HTMLButtonElement>('btn-toggle')
  const elProgress = $<HTMLInputElement>('progress')
  const elTimeCur = $('time-cur')
  const elTimeTotal = $('time-total')
  const elVolume = $<HTMLInputElement>('volume')
  const elList = $<HTMLUListElement>('playlist')
  const elCount = $('track-count')
  const elOnlineStatus = $('online-status')
  const elSearchInput = $<HTMLInputElement>('search-input')
  const elSearchResults = $<HTMLUListElement>('search-results')

  audio.volume = ((await api.storeGet<number>('volume')) ?? 70) / 100
  elVolume.value = String(Math.round(audio.volume * 100))

  // ---------- Web Audio 频谱分析 → 节拍/能量 ----------
  const actx = new AudioContext()
  const srcNode = actx.createMediaElementSource(audio)
  const analyser = actx.createAnalyser()
  analyser.fftSize = 256
  analyser.smoothingTimeConstant = 0.5
  srcNode.connect(analyser)
  analyser.connect(actx.destination)
  const freqData = new Uint8Array(analyser.frequencyBinCount)
  const bassHistory: number[] = []
  let lastBeat = 0

  function analyse(): void {
    requestAnimationFrame(analyse)
    if (audio.paused) {
      sink.levels(0, 0, false)
      return
    }
    analyser.getByteFrequencyData(freqData)
    let bassSum = 0
    for (let i = 1; i <= 8; i++) bassSum += freqData[i]
    const bass = bassSum / 8 / 255
    let total = 0
    for (let i = 0; i < freqData.length; i++) total += freqData[i]
    const energy = total / freqData.length / 255
    sink.levels(bass, energy, true)
    // 开发诊断用
    ;(window as { __lastLevels?: object }).__lastLevels = { bass, energy }

    // 节拍检测：低频能量显著高于近期均值
    bassHistory.push(bass)
    if (bassHistory.length > 43) bassHistory.shift()
    const avg = bassHistory.reduce((a, b) => a + b, 0) / bassHistory.length
    const now = performance.now()
    if (bass > avg * 1.35 && bass > 0.15 && now - lastBeat > 250) {
      lastBeat = now
      sink.beat(Math.min(1, (bass - avg) * 3))
    }
  }
  analyse()

  // ---------- 歌词 ----------
  const elLyric = $('lyric')
  let lyrics: LyricLine[] = []
  let lyricIdx = -1

  async function loadLyrics(t: Track): Promise<void> {
    lyrics = []
    lyricIdx = -1
    elLyric.textContent = ''
    if (t.online && t.id) {
      const text = await api.onlineLyric(t.id)
      if (text) lyrics = parseLrc(text)
    } else {
      const bytes = await api.loadLyrics(t.path)
      if (bytes) lyrics = parseLrc(decodeLrc(bytes))
    }
  }

  function syncLyric(): void {
    if (!lyrics.length) return
    const t = audio.currentTime
    let idx = -1
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].time <= t) idx = i
      else break
    }
    if (idx !== lyricIdx) {
      lyricIdx = idx
      elLyric.textContent = idx >= 0 ? lyrics[idx].text : ''
    }
  }

  function reportState(): void {
    api.reportPlayerState({
      playing: !audio.paused,
      title: tracks[index] ? tracks[index].title : undefined
    })
  }

  function renderList(): void {
    elList.innerHTML = ''
    tracks.forEach((t, i) => {
      const li = document.createElement('li')
      li.textContent = t.artist ? `${t.title} - ${t.artist}` : t.title
      li.title = li.textContent
      if (i === index) li.classList.add('active')
      li.addEventListener('click', () => {
        index = i
        load(true)
      })
      elList.appendChild(li)
    })
    elCount.textContent = tracks.length ? `${tracks.length} 首` : ''
  }

  function updateNowPlaying(): void {
    const t = tracks[index]
    elTitle.textContent = t ? t.title : '未播放'
    elArtist.textContent = t ? t.artist || '未知歌手' : '导入文件夹开始听歌'
    elCover.style.backgroundImage = ''
    if (t) {
      api.getCover(t.path).then((url) => {
        // 异步返回时确认仍是当前曲目
        if (url && tracks[index] && tracks[index].path === t.path) {
          elCover.style.backgroundImage = `url(${url})`
        }
      })
    }
    elList.querySelectorAll('li').forEach((li, i) => {
      li.classList.toggle('active', i === index)
    })
  }

  let failStreak = 0

  async function load(autoplay: boolean): Promise<void> {
    const t = tracks[index]
    if (!t) return
    if (t.online && t.id) {
      // 在线播放地址有时效，每次播放重新解析；失败(VIP/下架)自动跳下一首
      const url = await api.onlineUrl(t.id)
      if (!url) {
        elOnlineStatus.textContent = `《${t.title}》无法播放（可能是 VIP 曲目），已跳过`
        failStreak++
        if (failStreak < tracks.length) step(1)
        return
      }
      audio.src = `media://remote/${encodeURIComponent(url)}`
    } else {
      audio.src = `media://local/${encodeURIComponent(t.path)}`
    }
    failStreak = 0
    if (autoplay) {
      audio.play().catch((err) => console.error('播放失败', err))
    }
    updateNowPlaying()
    loadLyrics(t)
    api.storeSet('currentIndex', index)
  }

  function toggle(): void {
    if (!tracks.length) return
    if (!audio.src) {
      load(true)
      return
    }
    if (audio.paused) audio.play().catch((err) => console.error('播放失败', err))
    else audio.pause()
  }

  function step(delta: number): void {
    if (!tracks.length) return
    index = (index + delta + tracks.length) % tracks.length
    load(true)
  }

  // --- 事件绑定 ---
  audio.addEventListener('play', () => {
    elToggle.textContent = '⏸'
    actx.resume().catch(() => {})
    reportState()
  })
  audio.addEventListener('pause', () => {
    elToggle.textContent = '▶'
    elLyric.textContent = ''
    lyricIdx = -1
    reportState()
  })
  audio.addEventListener('ended', () => step(1))
  audio.addEventListener('timeupdate', () => {
    if (!seeking && audio.duration) {
      elProgress.value = String(Math.round((audio.currentTime / audio.duration) * 1000))
    }
    elTimeCur.textContent = fmt(audio.currentTime)
    elTimeTotal.textContent = fmt(audio.duration)
    syncLyric()
  })

  elToggle.addEventListener('click', toggle)
  $('btn-prev').addEventListener('click', () => step(-1))
  $('btn-next').addEventListener('click', () => step(1))
  $('btn-close-panel').addEventListener('click', () => panel.classList.add('hidden'))

  elProgress.addEventListener('pointerdown', () => (seeking = true))
  elProgress.addEventListener('change', () => {
    if (audio.duration) {
      audio.currentTime = (Number(elProgress.value) / 1000) * audio.duration
    }
    seeking = false
  })

  elVolume.addEventListener('input', () => {
    audio.volume = Number(elVolume.value) / 100
    api.storeSet('volume', Number(elVolume.value))
  })

  $('btn-import').addEventListener('click', async () => {
    const imported = await api.importFolder()
    if (!imported || !imported.length) return
    tracks = imported
    index = 0
    api.storeSet('playlist', tracks)
    api.storeSet('currentIndex', 0)
    renderList()
    load(true)
  })

  $('btn-clear').addEventListener('click', () => {
    audio.pause()
    audio.removeAttribute('src')
    tracks = []
    index = 0
    api.storeSet('playlist', [])
    api.storeSet('currentIndex', 0)
    renderList()
    updateNowPlaying()
    reportState()
  })

  // ---------- Tab 切换 ----------
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn))
      for (const page of ['local', 'online', 'settings']) {
        document.getElementById(`tab-${page}`)?.classList.toggle('hidden', page !== btn.dataset.tab)
      }
    })
  })

  // ---------- 在线搜索 ----------
  async function doSearch(): Promise<void> {
    const kw = elSearchInput.value.trim()
    if (!kw) return
    elOnlineStatus.textContent = '搜索中…'
    elSearchResults.innerHTML = ''
    const results = await api.onlineSearch(kw)
    if (!results) {
      elOnlineStatus.textContent = '搜索失败，请检查网络'
      return
    }
    elOnlineStatus.textContent = results.length ? `${results.length} 个结果，点击播放` : '没有找到结果'
    for (const r of results) {
      const li = document.createElement('li')
      li.textContent = `${r.title} - ${r.artist}`
      li.title = li.textContent
      li.addEventListener('click', () => {
        const track: Track = {
          path: `ncm:${r.id}`,
          title: r.title,
          artist: r.artist,
          duration: r.duration,
          id: r.id,
          online: true
        }
        const existing = tracks.findIndex((t) => t.online && t.id === r.id)
        if (existing >= 0) {
          index = existing
        } else {
          tracks.splice(index + 1, 0, track)
          index = Math.min(index + 1, tracks.length - 1)
          api.storeSet('playlist', tracks)
          renderList()
        }
        load(true)
      })
      elSearchResults.appendChild(li)
    }
  }
  $('btn-search').addEventListener('click', doSearch)
  elSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch()
  })

  // 托盘命令
  api.onPlayerCmd((cmd) => {
    switch (cmd.type) {
      case 'toggle':
        toggle()
        break
      case 'prev':
        step(-1)
        break
      case 'next':
        step(1)
        break
      case 'panel':
        panel.classList.toggle('hidden')
        break
    }
  })

  // 初始渲染（不自动播放，等用户操作）
  renderList()
  if (tracks[index]) {
    updateNowPlaying()
  }
  reportState()

  return {
    togglePanel: () => panel.classList.toggle('hidden'),
    hidePanel: () => panel.classList.add('hidden'),
    isPanelVisible: () => !panel.classList.contains('hidden'),
    getPanelRect: () => (panel.classList.contains('hidden') ? null : panel.getBoundingClientRect())
  }
}
