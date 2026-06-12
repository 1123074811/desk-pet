import './style.css'
import { initPet, type Pet } from './pet'
import { initPlayer, type Player } from './player'

async function bootstrap(): Promise<void> {
  let pet: Pet | null = null
  let player: Player | null = null

  // --- 鼠标穿透管理 ---
  // 窗口默认全穿透(forward 模式下仍能收到 mousemove)，
  // 当鼠标进入宠物或面板区域时关闭穿透以接收点击。
  let passthrough = true
  function setPassthrough(v: boolean): void {
    if (passthrough === v) return
    passthrough = v
    window.petApi.setPassthrough(v)
  }

  function isInteractive(x: number, y: number): boolean {
    if (pet?.isDragging()) return true
    const rect = player?.getPanelRect()
    if (rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
      return true
    }
    const b = pet?.getBounds()
    if (b && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) {
      return true
    }
    return false
  }

  window.addEventListener('mousemove', (e) => {
    setPassthrough(!isInteractive(e.clientX, e.clientY))
  })
  document.addEventListener('mouseleave', () => {
    if (!pet?.isDragging()) setPassthrough(true)
  })

  // 右键宠物 → 打开/收起播放面板
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    const b = pet?.getBounds()
    if (b && e.clientX >= b.x && e.clientX <= b.x + b.width && e.clientY >= b.y) {
      player?.togglePanel()
    }
  })

  pet = await initPet(() => {
    // 点击宠物的额外反馈（预留：聊天气泡等）
  })
  player = await initPlayer({
    levels: (bass, energy, playing) => pet?.setMusicLevels(bass, energy, playing),
    beat: (strength) => pet?.onBeat(strength)
  })
}

bootstrap().catch((err) => {
  console.error('启动失败', err)
})
