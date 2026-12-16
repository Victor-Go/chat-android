/**
 * Where the server is. The addresses come from the build, as for the web page: each a pool of several (the first preferred; when one
 * does not answer the shared client moves to the next), with the signed address list in front of them when the build has its key.
 */
import { configure, updateLanes } from '../../chat-front/src/chat/client'
import { builtPools, getConfig, setPools } from '../../chat-front/src/chat/config'
import { appMessages } from '../../chat-front/src/chat/i18nApp'
import { useLangStore } from '../../chat-front/src/chat/lang'
import { Api, setClientVersion } from '../../chat-front/src/chat/net/api'
import { importEndpoints, onPoolsChanged, refreshEndpoints, type EndpointDeps, type ImportResult } from '../../chat-front/src/chat/net/endpoints'
import { Keys, Shell } from '../native'
import { setSocketOrigin } from '../platform/socket'
import { configureAlerts } from './alerts'

export type LockWhy = 'expired' | 'kicked' | 'replaced'

export const server: { api: Api | null; why: LockWhy | null } = { api: null, why: null }

/** The phone keeps the newest list and takes any address it names: there is no page policy here, and no way to redeploy the app. */
const lists: EndpointDeps = { anyHost: true, store: { load: () => Keys.readList(), save: (text) => Keys.writeList(text) } }

/** A pasted line (the sign-in and unlock screens). */
export const takeAddresses = (text: string): Promise<ImportResult> => importEndpoints(text, lists)

let asked = 0
/** The server could not be reached: it may have moved. At most once a minute. */
export function lookAgain(): void {
  if (Date.now() - asked < 60_000) return
  asked = Date.now()
  void refreshEndpoints(lists).catch(() => undefined)
}

export async function connect(): Promise<void> {
  setClientVersion(Shell.version())
  // The web page's own address: the origin the server allows, and what a relative address of the signed list is read against.
  const origin = String(import.meta.env.VITE_CHAT_ORIGIN ?? (__DEV__ ? 'http://localhost' : '')).replace(/\/+$/, '')
  setSocketOrigin(origin)
  ;(globalThis as { location?: { origin: string } }).location = { origin }
  onPoolsChanged(() => {
    const { api, ws } = getConfig()
    updateLanes(api, ws)
    configureAlerts()
  })
  asked = Date.now()
  await Promise.race([refreshEndpoints(lists).catch(() => undefined), new Promise<void>((r) => setTimeout(r, 2500))])
  // A development build with no address talks to the server on the computer it is connected to (adb reverse).
  if (__DEV__ && !builtPools().api.length) setPools({ api: ['http://localhost:8788'], ws: ['ws://localhost:8788/ws'] })
  const { api, ws } = getConfig()
  server.api = api.length ? new Api(api) : null
  const text = () => appMessages[useLangStore.getState().lang]
  configure(server.api, ws, {
    notifyTitle: (who) => text().notifyTitle(who),
    callTitle: (who) => text().callNotifyTitle(who),
    unreachable: lookAgain,
    lockNotice: (why) => {
      server.why = why
      return why === 'expired' ? text().lockedExpired : why === 'replaced' ? text().lockedReplaced : text().lockedKicked
    },
  })
}
