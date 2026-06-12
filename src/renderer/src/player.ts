import type { Track } from '../../preload/index'

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

function fmt(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export interface Player {
  togglePanel: () => void
  isPanelVisible: () => boolean
  getPanelRect: () => DOMRect | null
}

export async function initPlayer(): Promise<Player> {
  const api = window.petApi
  const panel = $('#panel'.slice(1))
  const audio = new Audio()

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

  audio.volume = ((await api.storeGet<number>('volume')) ?? 70) / 100
  elVolume.value = String(Math.round(audio.volume * 100))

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

  function load(autoplay: boolean): void {
    const t = tracks[index]
    if (!t) return
    audio.src = `media://local/${encodeURIComponent(t.path)}`
    if (autoplay) {
      audio.play().catch((err) => console.error('播放失败', err))
    }
    updateNowPlaying()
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
    reportState()
  })
  audio.addEventListener('pause', () => {
    elToggle.textContent = '▶'
    reportState()
  })
  audio.addEventListener('ended', () => step(1))
  audio.addEventListener('timeupdate', () => {
    if (!seeking && audio.duration) {
      elProgress.value = String(Math.round((audio.currentTime / audio.duration) * 1000))
    }
    elTimeCur.textContent = fmt(audio.currentTime)
    elTimeTotal.textContent = fmt(audio.duration)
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
    isPanelVisible: () => !panel.classList.contains('hidden'),
    getPanelRect: () => (panel.classList.contains('hidden') ? null : panel.getBoundingClientRect())
  }
}
