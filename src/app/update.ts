/**
 * The app's own updates. While the app is unlocked it asks now and then (at most every six hours) whether a newer version is
 * published, and downloads it by itself. A finished download is offered once, and always shows on the "Me" page. Nothing is installed
 * without the person saying yes. No question is put during a call or in the five seconds after it, nor while the app is locked.
 */
import { create } from 'zustand'
import { callInProgress } from '../../chat-front/src/chat/client'
import { useChat } from '../../chat-front/src/chat/store'
import { onNative, Shell, Update } from '../native'

export type UpdatePhase = 'none' | 'available' | 'downloading' | 'ready'

export const useUpdate = create<{ phase: UpdatePhase; version: string; done: number; total: number }>(() => ({ phase: 'none', version: '', done: 0, total: 0 }))

const CHECK_EVERY = 6 * 60 * 60 * 1000
const AFTER_CALL = 5000

type Latest = NonNullable<Awaited<ReturnType<typeof Update.latest>>>
let info: Latest | null = null
let lastCheck = -Infinity
let lastCallEnd = -Infinity
let declined = ''
let offered = ''
let asking = false

const isNewer = (a: string, b: string): boolean => {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

async function download(): Promise<void> {
  if (!info) return
  useUpdate.setState({ phase: 'downloading', version: info.version, done: 0, total: info.size })
  const started = await Update.download(info.url, info.size, info.sha256, info.version).catch(() => false)
  if (!started) useUpdate.setState({ phase: 'available' })
}

/** Asks whether there is a newer version, and starts fetching it. Quiet when it can not be asked: it is tried again later. */
export async function checkUpdate(): Promise<void> {
  const { phase } = useUpdate.getState()
  if (asking || phase === 'downloading' || phase === 'ready') return
  const now = Shell.elapsed()
  if (now - lastCheck < CHECK_EVERY) return
  asking = true
  lastCheck = now
  try {
    const found = await Update.latest()
    if (!found || !/^\d+\.\d+\.\d+$/.test(found.version) || !isNewer(found.version, Shell.version())) return void useUpdate.setState({ phase: 'none' })
    info = found
    if (await Update.ready(found.version)) return void useUpdate.setState({ phase: 'ready', version: found.version })
    if (declined === found.version) return void useUpdate.setState({ phase: 'available', version: found.version })
    await download()
  } catch {
    // Not reachable now.
  } finally {
    asking = false
  }
}

/** The person asks now (the update page): as above, without the waiting time, and the answer is told. */
export async function checkNow(): Promise<'latest' | 'found' | 'unreachable'> {
  const { phase } = useUpdate.getState()
  if (phase === 'downloading' || phase === 'ready') return 'found'
  try {
    const found = await Update.latest()
    lastCheck = Shell.elapsed()
    if (!found || !/^\d+\.\d+\.\d+$/.test(found.version) || !isNewer(found.version, Shell.version())) {
      useUpdate.setState({ phase: 'none' })
      return 'latest'
    }
    info = found
    if (await Update.ready(found.version)) useUpdate.setState({ phase: 'ready', version: found.version })
    else {
      declined = ''
      await download()
    }
    return 'found'
  } catch {
    return 'unreachable'
  }
}

/** The person stops the download. The version stays offered, to be fetched when they say so. */
export const cancelDownload = (): void => Update.cancel()

/** The person asks for a download they stopped. */
export function resumeDownload(): Promise<void> {
  declined = ''
  return download()
}

/** Hands the downloaded package to the system installer. */
export const installNow = async (): Promise<'permission' | 'missing' | 'started' | 'failed'> => {
  const { version } = useUpdate.getState()
  return Update.install(version).catch(() => 'failed' as const)
}

const callActive = (st: { call: { phase?: string } | null }) => !!st.call && st.call.phase !== 'ended'

/**
 * Runs while the app is unlocked (`canRun`). `offer` puts the question once for each downloaded version, as soon as there is no call
 * and none ended in the last five seconds.
 */
export function startUpdates(canRun: () => boolean, offer: (version: string) => void): () => void {
  const stops = [
    onNative<{ done: number; total: number }>('chatUpdateProgress', (p) => useUpdate.setState({ done: p.done, total: p.total })),
    onNative<{ ok: boolean; cancelled: boolean; version: string }>('chatUpdateDone', (d) => {
      if (d.ok) useUpdate.setState({ phase: 'ready', version: d.version })
      else if (d.cancelled) {
        declined = d.version
        useUpdate.setState({ phase: 'available' })
      } else {
        useUpdate.setState({ phase: 'none' })
        lastCheck = Shell.elapsed()
      }
    }),
  ]
  const unsubscribe = useChat.subscribe((st, before) => {
    if (callActive(before) && !callActive(st)) lastCallEnd = Shell.elapsed()
  })
  const tick = () => {
    if (!canRun()) return
    void checkUpdate()
    const { phase, version } = useUpdate.getState()
    if (phase !== 'ready' || offered === version || callInProgress() || callActive(useChat.getState())) return
    if (Shell.elapsed() - lastCallEnd < AFTER_CALL) return
    offered = version
    offer(version)
  }
  const timer = setInterval(tick, 5000)
  tick()
  return () => {
    clearInterval(timer)
    unsubscribe()
    stops.forEach((stop) => stop())
  }
}
