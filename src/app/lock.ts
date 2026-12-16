/** When the app locks, and which screen is in front. */
import { AppState as Activity } from 'react-native'
import { create } from 'zustand'
import { callInProgress, closeLocalData, lock as signOut, touch } from '../../chat-front/src/chat/client'
import { appMessages } from '../../chat-front/src/chat/i18nApp'
import { useLangStore } from '../../chat-front/src/chat/lang'
import { useChat } from '../../chat-front/src/chat/store'
import { lockAdmin, unlockedNow } from '../../chat-front/src/chat/adminLock'
import { Audio, Browser, onNative, Shell } from '../native'
import { setCovered } from '../platform/browser'
import { connect, server } from './server'
import { askToNotify, listen, resumeFromAlerts } from './alerts'
import { askAtFirstStart } from './permissions'
import { forget, registration } from './device'
import { words } from './words'

export const IDLE_MS = 5 * 60_000

export type Screen = 'loading' | 'password' | 'setup' | 'unlock' | 'main'

interface AppState {
  screen: Screen
  /** Why the person is on this screen; worded when shown, so that it follows the language. */
  notice: (() => string) | null
  /** A call goes on and the app was left: only the call is shown until the code is entered. */
  covered: boolean
  /** Signed in with the code: no management. */
  pin: boolean
}

export const useApp = create<AppState>(() => ({ screen: 'loading', notice: null, covered: false, pin: false }))

let lastTouch = 0
export const touched = (): void => {
  lastTouch = Shell.elapsed()
  // The server ends a session nobody is heard from (at most once a minute goes out).
  touch()
}

const cover = (on: boolean) => {
  if (on) {
    Browser.close()
    closeLocalData() // the session goes on for the call; the keys of what is kept on the phone do not
  }
  setCovered(on)
  useApp.setState({ covered: on })
}

/**
 * The screen to sign in on: the code when this phone has one, else the password. Also after the end of the term: the code opens nothing
 * then, but the duress code still locks the account, so it is the server that answers.
 */
async function signedOutScreen(notice: AppState['notice']): Promise<void> {
  Browser.close()
  const reg = await registration()
  cover(false)
  useApp.setState({ screen: reg ? 'unlock' : 'password', notice })
  if (reg) listen()
}

let leaving = false
/** Runs something that ends the session on purpose, so that it is not taken for the server ending it. */
export async function quietly<T>(work: () => Promise<T>): Promise<T> {
  leaving = true
  try {
    return await work()
  } finally {
    leaving = false
  }
}
/** Locks now: keys, token and everything read are dropped and the session ended. */
export async function lockNow(notice: AppState['notice'] = null): Promise<void> {
  if (useApp.getState().screen === 'loading') return
  leaving = true
  signOut(null)
  leaving = false
  Audio.stopClip()
  await signedOutScreen(notice)
}

/** The app was left or sat idle. A call goes on, with everything else covered. */
export function leave(): void {
  const { screen } = useApp.getState()
  if (screen !== 'main' && screen !== 'setup') return
  if (callInProgress()) cover(true)
  else void lockNow()
}

export function uncover(): void {
  touched()
  cover(false)
}

/** A password sign-in or an unlock went through. */
export function signedIn(next: 'setup' | 'main', pin?: boolean): void {
  touched()
  cover(false)
  // Management asks for the password first after an unlock with the code; a password sign-in has just proved it.
  if (pin === true) lockAdmin()
  else if (pin === false) unlockedNow()
  useApp.setState({ screen: next, notice: null, ...(pin === undefined ? {} : { pin }) })
  void resumeFromAlerts().then(() => (next === 'main' ? registration().then((reg) => (reg ? askToNotify() : undefined)) : undefined))
  // Left while the sign-in was still working: lock at once.
  if (Activity.currentState === 'background') leave()
}

let started = false
export async function start(): Promise<void> {
  if (started) return
  started = true
  await connect()
  touched()
  // Before any screen: what a screen measures as it opens would otherwise include the time the questions took.
  await askAtFirstStart().catch(() => undefined)
  touched()
  await signedOutScreen(null)

  onNative('chatLeft', leave)
  onNative('chatScreenOff', leave)
  onNative('chatBrowserTouch', touched)
  // A call must not ring behind a web page.
  useChat.subscribe((s, before) => {
    if (s.call && !before.call) Browser.close()
  })

  // The session ended under the app's feet: by the server, or by its time.
  useChat.subscribe((s, before) => {
    if (s.phase === before.phase) return
    if (s.phase !== 'out' || before.phase !== 'ready' || leaving) return
    const why = server.why
    server.why = null
    const text = (key: 'lockedReplaced' | 'lockedKicked' | 'lockedExpired') => () => appMessages[useLangStore.getState().lang][key]
    // Signed out by the server (a forced sign-out, a suspension, a sign-in elsewhere): the phone's registration is over as well.
    if (why === 'kicked' || why === 'replaced') {
      void forget().then(() => signedOutScreen(text(why === 'replaced' ? 'lockedReplaced' : 'lockedKicked')))
    } else void signedOutScreen(text('lockedExpired'))
  })
  // A call that was covered has ended: now lock for real.
  useChat.subscribe((s, before) => {
    if (useApp.getState().covered && before.call && (!s.call || s.call.phase === 'ended')) void lockNow()
  })

  setInterval(() => {
    const { screen, covered } = useApp.getState()
    if ((screen !== 'main' && screen !== 'setup') || covered || callInProgress()) {
      if (callInProgress()) touched()
      return
    }
    if (Shell.elapsed() - lastTouch >= IDLE_MS) return void lockNow(() => words().idle)
    // The term of the password sign-in is over, however busy the app is.
    void registration().then(async (reg) => {
      if (reg && screen === 'main' && Date.now() + useChat.getState().clockSkew >= reg.expiresAt) await lockNow()
    })
  }, 5000)
}
