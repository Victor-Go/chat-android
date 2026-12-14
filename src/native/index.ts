/** The app's own native modules (android/app/src/main/java). */
import { DeviceEventEmitter, NativeModules } from 'react-native'

export interface AudioState {
  inCall: boolean
  route: string
  available: string[]
  proximity: boolean
}

export const Audio = NativeModules.ChatAudio as {
  refresh(): void
  startCall(): void
  endCall(): void
  setRoute(route: string): void
  startCapture(): void
  play(data: string): void
  stopRelay(): void
  playClip(data: string): Promise<void>
  stopClip(): void
  tone(kind: 'ring' | 'ringback' | 'chime' | 'none'): void
}

export const Keys = NativeModules.ChatKeys as {
  create(): Promise<string>
  hmac(data: string): Promise<string>
  sign(text: string): Promise<string>
  seal(plain: string): Promise<string>
  open(sealed: string): Promise<string>
  readState(): Promise<string | null>
  writeState(json: string): Promise<null>
  readList(): Promise<string | null>
  writeList(json: string): Promise<null>
  wipe(): Promise<null>
}

export const Shell = NativeModules.ChatShell as {
  openLink(url: string): Promise<boolean>
  copy(text: string): void
  paste(): Promise<string>
  utcOffset(ms: number): number
  elapsed(): number
  background(): void
  version(): string
}

/** Alerts while the app is locked (AlertService). */
export const Alerts = NativeModules.ChatAlerts as {
  configure(json: string): void
  listen(on: boolean): void
  stop(): void
  forget(): void
  takeCall(): Promise<string>
  enabled(): Promise<boolean>
  setEnabled(on: boolean): void
  batteryExempt(): Promise<boolean>
  askBattery(): void
  firstStart(): Promise<boolean>
}

export const Media = NativeModules.ChatMedia as {
  pick(): Promise<{ type: string; name: string; size: number } | null>
  load(): Promise<{ width: number; height: number }>
  encode(type: string, width: number, height: number, quality: number): Promise<string>
  release(): void
}

/** Pages of our own sites, shown over the app: BrowserModule.kt. */
export const Browser = NativeModules.ChatBrowser as {
  open(url: string, barColor: string, textColor: string, closeLabel: string): void
  close(): void
}

export const onNative = <T>(event: string, run: (data: T) => void): (() => void) => {
  const sub = DeviceEventEmitter.addListener(event, run)
  return () => sub.remove()
}
