import * as PIXI from 'pixi.js'
import { Live2DModel } from 'pixi-live2d-display/cubism4'

Live2DModel.registerTicker(PIXI.Ticker as never)

const CANVAS_W = 360
const CANVAS_H = 640
// 模型显示区域（窗口下半部分）
const MODEL_MAX_W = 330
const MODEL_MAX_H = 440

export interface Pet {
  /** 模型在窗口内的包围盒，未加载完成时为 null */
  getBounds: () => { x: number; y: number; width: number; height: number } | null
  isDragging: () => boolean
  /** 播放一个随机点击动作 */
  tap: () => void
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

  const model = await Live2DModel.from('models/haru/haru_greeter_t03.model3.json', {
    autoInteract: false
  })

  const scale = Math.min(MODEL_MAX_W / model.width, MODEL_MAX_H / model.height)
  model.scale.set(scale)
  model.anchor.set(0.5, 1)
  model.position.set(CANVAS_W / 2, CANVAS_H - 4)
  app.stage.addChild(model)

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

  function playTapMotion(): void {
    // Haru 模型有 Tap 动作组；随机播放其中一个
    model.motion('Tap')
    onTap()
  }

  window.addEventListener('pointerdown', async (e) => {
    if (e.button !== 0) return
    if (!inModel(e.clientX, e.clientY)) return
    // 点在面板上时不处理（面板在模型上方有自己的交互）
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

  return {
    getBounds: () => modelBounds(),
    isDragging: () => dragging,
    tap: playTapMotion
  }
}
