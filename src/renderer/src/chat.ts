import type { Pet } from './pet'

const MAX_HISTORY = 20

export interface Chat {
  isOpen: () => boolean
  toggle: () => void
  hide: () => void
  getRect: () => DOMRect | null
}

export function initChat(pet: Pet): Chat {
  const api = window.petApi
  const box = document.getElementById('chatbox') as HTMLDivElement
  const bubble = document.getElementById('chat-bubble') as HTMLDivElement
  const input = document.getElementById('chat-input') as HTMLInputElement
  const btnSend = document.getElementById('btn-chat-send') as HTMLButtonElement

  const history: { role: string; content: string }[] = []
  let streaming = ''
  let busy = false

  api.onAiChunk((delta) => {
    streaming += delta
    bubble.textContent = streaming
    bubble.scrollTop = bubble.scrollHeight
  })

  async function send(): Promise<void> {
    const text = input.value.trim()
    if (!text || busy) return
    busy = true
    input.value = ''
    history.push({ role: 'user', content: text })
    streaming = ''
    bubble.textContent = '…'
    bubble.classList.remove('hidden')
    pet.tap() // 说话时来个动作

    const r = await api.aiChat(history.slice(-MAX_HISTORY))
    if (r.error) {
      bubble.textContent = r.error
      history.pop() // 失败的提问不进上下文
    } else if (streaming) {
      history.push({ role: 'assistant', content: streaming })
    } else {
      bubble.textContent = '（没有收到回复）'
    }
    busy = false
    input.focus()
  }

  btnSend.addEventListener('click', send)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') send()
    e.stopPropagation()
  })

  document.getElementById('btn-chat-clear')?.addEventListener('click', () => {
    history.length = 0
    bubble.textContent = '记忆已清空，我们重新认识吧～'
  })

  document.getElementById('btn-chat-close')?.addEventListener('click', () => {
    box.classList.add('hidden')
  })

  return {
    isOpen: () => !box.classList.contains('hidden'),
    toggle: () => {
      box.classList.toggle('hidden')
      if (!box.classList.contains('hidden')) input.focus()
    },
    hide: () => box.classList.add('hidden'),
    getRect: () => (box.classList.contains('hidden') ? null : box.getBoundingClientRect())
  }
}
