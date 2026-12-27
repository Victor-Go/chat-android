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
  /** The public half of the signing key there is, without making new keys. */
  current(): Promise<string>
  hmac(data: string): Promise<string>
  sign(text: string): Promise<string>
  seal(plain: string): Promise<string>
  open(sealed: string): Promise<string>
  readState(): Promise<string | null>
  writeState(json: string): Promise<null>
  readList(): Promise<string | null>
  writeList(json: string): Promise<null>
  /** A tag for something remembered about an account without keeping the account (a Keystore key of its own). */
  hint(data: string): Promise<string>
  readHints(): Promise<string | null>
  writeHints(json: string): Promise<null>
  forgetHints(): Promise<null>
  wipe(): Promise<null>
}

/** Names and bytes of the local data, already encrypted (StoreModule.kt). Bytes cross as base64url. */
export const LocalStore = NativeModules.ChatStore as {
  get(key: string): Promise<string | null>
  list(prefix: string): Promise<string[]>
  write(owner: string, puts: string[], deletes: string[], prefixes: string[]): Promise<null>
  reset(owner: string): Promise<null>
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
  /** The keyboard in use: its package, and whether it came with the phone. Null when it can not be told. */
  inputMethod(): Promise<{ id: string; system: boolean } | null>
  /** Asks the keyboard of the focused field not to learn from what is typed. */
  privateInput(): void
  /** Puts the phone's own keyboard away. */
  hideKeyboard(): void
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
  /** Any file: a picture is held as after `pick`; anything else comes with its bytes as base64 when it is not over `limit`. Null when nothing was picked. */
  pickFile(limit: number): Promise<{ name: string; size: number; data?: string; picture?: boolean; type?: string } | null>
  /** Saves to the place the person chooses; false when they give up. */
  saveFile(name: string, data: string): Promise<boolean>
}

/** Pages of our own sites, shown over the app: BrowserModule.kt. */
export const Browser = NativeModules.ChatBrowser as {
  open(url: string, barColor: string, textColor: string, closeLabel: string): void
  close(): void
}

/** The clicks of the app's own keyboard (KeySoundModule.kt): heard only while the phone's touch sounds are on. */
export const KeySound = NativeModules.ChatKeySound as {
  prepare(): void
  play(kind: 'key' | 'delete' | 'modifier'): void
}

/** Updates of the app itself (UpdateModule.kt). */
export const Update = NativeModules.ChatUpdate as {
  /** The newest published version, or null. */
  latest(): Promise<{ version: string; url: string; size: number; sha256: string | null } | null>
  /** Whether a good package of that version is already on the phone. */
  ready(version: string): Promise<boolean>
  /** Starts the download; "chatUpdateProgress" and "chatUpdateDone" follow. */
  download(url: string, size: number, sha256: string | null, version: string): Promise<boolean>
  cancel(): void
  install(version: string): Promise<'permission' | 'missing' | 'started' | 'failed'>
}

export const onNative = <T>(event: string, run: (data: T) => void): (() => void) => {
  const sub = DeviceEventEmitter.addListener(event, run)
  return () => sub.remove()
}
