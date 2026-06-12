export async function initSettings(): Promise<void> {
  const api = window.petApi
  const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement

  const elBaseUrl = $('ai-baseurl') as HTMLInputElement
  const elKey = $('ai-key') as HTMLInputElement
  const elModel = $('ai-model') as HTMLInputElement
  const elPersona = $('ai-persona') as HTMLTextAreaElement
  const elAiStatus = $('ai-status')
  const elModelStatus = $('model-status')

  const cfg = await api.aiConfigGet()
  elBaseUrl.value = cfg.baseUrl
  elModel.value = cfg.model
  elPersona.value = cfg.persona
  elKey.placeholder = cfg.hasKey ? '已保存，留空则不修改' : '填入你的 API Key'

  $('btn-save-ai').addEventListener('click', async () => {
    await api.aiConfigSet({
      baseUrl: elBaseUrl.value,
      model: elModel.value,
      persona: elPersona.value,
      apiKey: elKey.value.trim() || undefined
    })
    elKey.value = ''
    elKey.placeholder = '已保存，留空则不修改'
    elAiStatus.textContent = '已保存 ✓'
    setTimeout(() => (elAiStatus.textContent = ''), 3000)
  })

  async function refreshModelStatus(): Promise<void> {
    const p = await api.modelGet()
    elModelStatus.textContent = p ? `当前模型: ${p}` : '当前模型: 默认 (Haru)'
  }
  refreshModelStatus()

  $('btn-model-choose').addEventListener('click', async () => {
    const r = await api.modelChoose()
    if (!r) return
    if (r.error) {
      elModelStatus.textContent = r.error
      return
    }
    // 切换模型最稳妥的方式是整页重载
    window.location.reload()
  })

  $('btn-model-reset').addEventListener('click', async () => {
    const p = await api.modelGet()
    await api.modelReset()
    if (p) window.location.reload()
    else refreshModelStatus()
  })
}
