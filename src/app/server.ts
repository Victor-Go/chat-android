/**
 * Where the server is. The addresses come from the build, as for the web page: each a pool of several (the first preferred; when one
 * does not answer the shared client moves to the next), with the signed address list in front of them when the build has its key.
 */
import { configure } from '../../chat-front/src/chat/client'
import { builtPools, getConfig, setPools } from '../../chat-front/src/chat/config'
import { appMessages } from '../../chat-front/src/chat/i18nApp'
import { useLangStore } from '../../chat-front/src/chat/lang'
import { Api } from '../../chat-front/src/chat/net/api'
import { refreshEndpoints } from '../../chat-front/src/chat/net/endpoints'
import { setSocketOrigin } from '../platform/socket'

export type LockWhy = 'expired' | 'kicked' | 'replaced'

export const server: { api: Api | null; why: LockWhy | null } = { api: null, why: null }

export async function connect(): Promise<void> {
  // The web page's own address: the origin the server allows, and what a relative address of the signed list is read against.
  const origin = String(import.meta.env.VITE_CHAT_ORIGIN ?? (__DEV__ ? 'http://localhost' : '')).replace(/\/+$/, '')
  setSocketOrigin(origin)
  ;(globalThis as { location?: { origin: string } }).location = { origin }
  await Promise.race([refreshEndpoints().catch(() => undefined), new Promise<void>((r) => setTimeout(r, 2500))])
  // A development build with no address talks to the server on the computer it is connected to (adb reverse).
  if (__DEV__ && !builtPools().api.length) setPools({ api: ['http://localhost:8788'], ws: ['ws://localhost:8788/ws'] })
  const { api, ws } = getConfig()
  server.api = api.length ? new Api(api) : null
  const text = () => appMessages[useLangStore.getState().lang]
  configure(server.api, ws, {
    notifyTitle: (who) => text().notifyTitle(who),
    callTitle: (who) => text().callNotifyTitle(who),
    lockNotice: (why) => {
      server.why = why
      return why === 'expired' ? text().lockedExpired : why === 'replaced' ? text().lockedReplaced : text().lockedKicked
    },
  })
}
