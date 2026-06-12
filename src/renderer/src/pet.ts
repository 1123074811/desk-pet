import * as PIXI from 'pixi.js'
import { Live2DModel } from 'pixi-live2d-display/cubism4'

Live2DModel.registerTicker(PIXI.Ticker as never)

const CANVAS_W = 360
const CANVAS_H = 640
// 模型显示区域（窗口下半部分）
const MODEL_MAX_W = 330
const MODEL_MAX_H = 440

interface CoreModel {
  addParameterValueById(id: string, value: number, weight?: number): void
  setParameterValueById(id: string, value: number, weight?: number): void
}

export interface Pet {
  /** 模型在窗口内的包围盒，未加载完成时为 null */
  getBounds: () => { x: number; y: number; width: number; height: number } | null
  isDragging: () => boolean
  /** 播放一个随机点击动作 */
  tap: () => void
  /** 每帧喂入音乐能量数据（0~1），驱动摆动与口型 */
  setMusicLevels: (bass: number, energy: number, playing: boolean) => void
  /** 节拍命中时调用，触发摆动脉冲 */
  onBeat: (strength: number) => void
}

export async function initPet(onTap: () => void): Promise<Pet> {
  const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement
  const app = new PIXI.Application({
    view: canvas,
    width: CANVAS_W,
    height: CANVAS_H,
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1
  })

  const DEFAULT_MODEL = 'models/haru/haru_greeter_t03.model3.json'
  let model: Live2DModel
  const customPath = await window.petApi.modelGet()
  try {
    const url = customPath ? 'model://local/' + customPath.replace(/\\/g, '/') : DEFAULT_MODEL
    model = await Live2DModel.from(url, { autoInteract: false })
  } catch (err) {
    console.error('自定义模型加载失败，回退默认模型', err)
    model = await Live2DModel.from(DEFAULT_MODEL, { autoInteract: false })
  }

  const scale = Math.min(MODEL_MAX_W / model.width, MODEL_MAX_H / model.height)
  model.scale.set(scale)
  model.anchor.set(0.5, 1)
  model.position.set(CANVAS_W / 2, CANVAS_H - 4)
  app.stage.addChild(model)

  // ---------- 音乐联动：在动作更新后叠加参数 ----------
  let musicBass = 0
  let musicEnergy = 0
  let musicPlaying = false
  let energySmooth = 0
  let mouthSmooth = 0
  let beatPulse = 0
  let swayPhase = 0
  let lastNow = performance.now()
  let lastMusicActive = 0

  const core = model.internalModel.coreModel as unknown as CoreModel
  const mm = model.internalModel.motionManager
  const origUpdate = mm.update.bind(mm)
  // 动作系统每帧写完参数后再叠加我们的偏移，确保同帧生效
  mm.update = (coreModel: never, now: number): boolean => {
    const handled = origUpdate(coreModel, now)
    const dt = Math.min((now - lastNow) / 1000, 0.1)
    lastNow = now

    energySmooth += (musicEnergy - energySmooth) * 0.08
    beatPulse *= Math.pow(0.05, dt) // 快速衰减
    const amp = Math.min(1, energySmooth * 1.3 + beatPulse * 0.6)

    if (musicPlaying && amp > 0.02) {
      swayPhase += dt * (1.6 + energySmooth * 3.0)
      core.addParameterValueById('ParamAngleX', Math.sin(swayPhase) * 14 * amp)
      core.addParameterValueById('ParamAngleZ', Math.sin(swayPhase * 0.7) * 9 * amp)
      core.addParameterValueById('ParamBodyAngleX', Math.sin(swayPhase + 0.6) * 7 * amp)
    }

    // 口型：低频能量模拟跟唱
    const mouthTarget = musicPlaying ? Math.max(0, Math.min(1, musicBass * 1.8 - 0.15)) : 0
    mouthSmooth += (mouthTarget - mouthSmooth) * 0.35
    if (musicPlaying) {
      core.setParameterValueById('ParamMouthOpenY', mouthSmooth)
    }
    return handled
  }

  // ---------- 拖拽 / 点击 ----------
  let dragging = false
  let moved = false
  let startScreen: [number, number] = [0, 0]
  let startWin: [number, number] = [0, 0]

  function modelBounds(): { x: number; y: number; width: number; height: number } {
    const b = model.getBounds()
    return { x: b.x, y: b.y, width: b.width, height: b.height }
  }

  function inModel(x: number, y: number): boolean {
    const b = modelBounds()
    return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height
  }

  // 不同模型的动作组命名各异，做通用选择：优先 Tap 类，其次任意非 Idle 组
  const settingsJson = model.internalModel.settings as unknown as {
    motions?: Record<string, unknown[]>
  }
  const motionGroups = Object.keys(settingsJson.motions ?? {})
  const tapGroups = motionGroups.filter((g) => /tap|touch|flick/i.test(g))
  const actionGroups = tapGroups.length
    ? tapGroups
    : motionGroups.filter((g) => !/idle/i.test(g))

  function playTapMotion(): void {
    if (actionGroups.length) {
      model.motion(actionGroups[Math.floor(Math.random() * actionGroups.length)])
    } else {
      model.expression()
    }
    onTap()
  }

  window.addEventListener('pointerdown', async (e) => {
    if (e.button !== 0) return
    if (!inModel(e.clientX, e.clientY)) return
    const el = document.elementFromPoint(e.clientX, e.clientY)
    if (el && el.closest('#panel')) return
    dragging = true
    moved = false
    startScreen = [e.screenX, e.screenY]
    startWin = await window.petApi.getWindowPos()
  })

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return
    const dx = e.screenX - startScreen[0]
    const dy = e.screenY - startScreen[1]
    if (!moved && Math.abs(dx) + Math.abs(dy) > 6) moved = true
    if (moved) {
      window.petApi.moveWindow(startWin[0] + dx, startWin[1] + dy)
    }
  })

  window.addEventListener('pointerup', () => {
    if (!dragging) return
    dragging = false
    if (moved) {
      window.petApi.endDrag()
    } else {
      playTapMotion()
    }
  })

  // ---------- 视线跟随 + 抚摸 ----------
  let petDistance = 0
  let lastPetPos: [number, number] | null = null
  let petCooldownUntil = 0

  window.addEventListener('mousemove', (e) => {
    // 视线跟随（穿透状态下也能收到 forward 的 mousemove）
    model.focus(e.clientX, e.clientY)

    // 抚摸检测：在头部区域（模型上部 1/4）持续滑动
    const b = modelBounds()
    const inHead =
      e.clientX >= b.x &&
      e.clientX <= b.x + b.width &&
      e.clientY >= b.y &&
      e.clientY <= b.y + b.height * 0.25
    if (inHead && !dragging) {
      if (lastPetPos) {
        petDistance += Math.abs(e.clientX - lastPetPos[0]) + Math.abs(e.clientY - lastPetPos[1])
      }
      lastPetPos = [e.clientX, e.clientY]
      if (petDistance > 500 && Date.now() > petCooldownUntil) {
        petDistance = 0
        petCooldownUntil = Date.now() + 6000
        model.expression() // 随机表情：被摸了很开心
        model.motion('Tap')
      }
    } else {
      lastPetPos = null
      petDistance = Math.max(0, petDistance - 2)
    }
  })

  // ---------- 空闲随机表情 ----------
  setInterval(() => {
    const idle = Date.now() - lastMusicActive > 15000
    if (idle && !dragging && Math.random() < 0.5) {
      model.expression()
    }
  }, 25000)

  return {
    getBounds: () => modelBounds(),
    isDragging: () => dragging,
    tap: playTapMotion,
    setMusicLevels: (bass, energy, playing) => {
      musicBass = bass
      musicEnergy = energy
      musicPlaying = playing
      if (playing) lastMusicActive = Date.now()
    },
    onBeat: (strength) => {
      beatPulse = Math.min(1, beatPulse + strength)
    }
  }
}
