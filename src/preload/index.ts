import { contextBridge, ipcRenderer } from 'electron'

export interface Track {
  path: string
  title: string
  artist: string
  duration: number
}

const api = {
  getWindowPos: (): Promise<[number, number]> => ipcRenderer.invoke('win:getPosition'),
  moveWindow: (x: number, y: number): void => ipcRenderer.send('win:move', x, y),
  endDrag: (): void => ipcRenderer.send('win:saveAndEndDrag'),
  setPassthrough: (ignore: boolean): void => ipcRenderer.send('win:setPassthrough', ignore),
  importFolder: (): Promise<Track[] | null> => ipcRenderer.invoke('dialog:importFolder'),
  getCover: (path: string): Promise<string | null> => ipcRenderer.invoke('track:cover', path),
  storeGet: <T>(key: string): Promise<T | undefined> => ipcRenderer.invoke('store:get', key),
  storeSet: (key: string, value: unknown): void => ipcRenderer.send('store:set', key, value),
  reportPlayerState: (state: { playing: boolean; title?: string }): void =>
    ipcRenderer.send('player:state', state),
  loadLyrics: (audioPath: string): Promise<Uint8Array | null> =>
    ipcRenderer.invoke('lyrics:load', audioPath),
  // AI 聊天
  aiConfigGet: (): Promise<{ baseUrl: string; model: string; persona: string; hasKey: boolean }> =>
    ipcRenderer.invoke('ai:config:get'),
  aiConfigSet: (cfg: {
    baseUrl: string
    model: string
    persona: string
    apiKey?: string
  }): Promise<boolean> => ipcRenderer.invoke('ai:config:set', cfg),
  aiChat: (messages: { role: string; content: string }[]): Promise<{ error?: string }> =>
    ipcRenderer.invoke('ai:chat', messages),
  onAiChunk: (cb: (delta: string) => void): void => {
    ipcRenderer.on('ai:chunk', (_e, delta) => cb(delta))
  },
  // 在线音乐
  onlineSearch: (
    keywords: string
  ): Promise<{ id: number; title: string; artist: string; duration: number }[] | null> =>
    ipcRenderer.invoke('online:search', keywords),
  onlineUrl: (id: number): Promise<string | null> => ipcRenderer.invoke('online:url', id),
  onlineLyric: (id: number): Promise<string | null> => ipcRenderer.invoke('online:lyric', id),
  // 模型管理
  modelGet: (): Promise<string | null> => ipcRenderer.invoke('model:get'),
  modelChoose: (): Promise<{ path?: string; error?: string } | null> =>
    ipcRenderer.invoke('model:choose'),
  modelReset: (): Promise<boolean> => ipcRenderer.invoke('model:reset'),
  onPlayerCmd: (cb: (cmd: { type: string }) => void): void => {
    ipcRenderer.on('player:cmd', (_e, cmd) => cb(cmd))
  },
  quit: (): void => ipcRenderer.send('app:quit')
}

export type PetApi = typeof api

contextBridge.exposeInMainWorld('petApi', api)
