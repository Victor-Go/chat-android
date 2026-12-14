/**
 * The little of a browser the shared sources look at: whether the page is being looked at, its events, and pictures held in memory
 * under an address.
 */
import { AppState, NativeModules } from 'react-native'
import { base64 } from '@scure/base'

type Listener = (e?: unknown) => void
const emitter = () => {
  const all = new Map<string, Set<Listener>>()
  return {
    addEventListener: (type: string, fn: Listener) => void (all.get(type) ?? all.set(type, new Set()).get(type)!).add(fn),
    removeEventListener: (type: string, fn: Listener) => void all.get(type)?.delete(fn),
    emit: (type: string) => all.get(type)?.forEach((fn) => fn()),
  }
}

const g = globalThis as unknown as Record<string, unknown>
const win = emitter()
const doc = emitter()
let covered = false
let callOver = false

const documentShim = {
  get hidden() {
    return AppState.currentState !== 'active'
  },
  get visibilityState() {
    return AppState.currentState === 'active' ? 'visible' : 'hidden'
  },
  hasFocus: () => AppState.currentState === 'active',
  documentElement: {
    hasAttribute: () => covered || callOver,
    setAttribute: () => undefined,
    removeAttribute: () => undefined,
  },
  addEventListener: doc.addEventListener,
  removeEventListener: doc.removeEventListener,
}

/** A full-screen call is over the chat: nothing under it counts as read either. */
export const setCallOver = (on: boolean): void => {
  callOver = on
}

/** The lock screen is over the chat: nothing under it counts as read. */
export const setCovered = (on: boolean): void => {
  covered = on
}

g.document = documentShim
g.addEventListener = win.addEventListener
g.removeEventListener = win.removeEventListener
AppState.addEventListener('change', () => {
  doc.emit('visibilitychange')
  if (AppState.currentState === 'active') win.emit('online')
})

// The device's language, for the first choice between Chinese and English.
const locale = String(NativeModules.I18nManager?.localeIdentifier ?? NativeModules.I18nManager?.getConstants?.().localeIdentifier ?? 'zh_CN')
const navigatorObject = (g.navigator ?? (g.navigator = {})) as Record<string, unknown>
Object.defineProperty(navigatorObject, 'languages', { value: [locale.replace('_', '-')], configurable: true })

class ChatBlob {
  readonly bytes: Uint8Array
  readonly type: string
  readonly size: number
  constructor(parts: Uint8Array[], options: { type?: string } = {}) {
    this.bytes = parts[0]
    this.type = options.type ?? ''
    this.size = parts[0].length
  }
  arrayBuffer(): Promise<ArrayBuffer> {
    return Promise.resolve(this.bytes.slice().buffer as ArrayBuffer)
  }
}
g.__ChatBlob = ChatBlob
// A picture's address is the picture itself: nothing is written to storage, and dropping the string drops the picture.
g.__objectUrls = {
  createObjectURL: (blob: ChatBlob) => `data:${blob.type};base64,${base64.encode(blob.bytes)}`,
  revokeObjectURL: () => undefined,
}
