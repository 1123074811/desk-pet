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
  onPlayerCmd: (cb: (cmd: { type: string }) => void): void => {
    ipcRenderer.on('player:cmd', (_e, cmd) => cb(cmd))
  },
  quit: (): void => ipcRenderer.send('app:quit')
}

export type PetApi = typeof api

contextBridge.exposeInMainWorld('petApi', api)
