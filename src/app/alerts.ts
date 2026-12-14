/** Alerts while the app is locked (docs/app-unlock.md of the server, section 7b). The listening itself is native (AlertService). */
import { PermissionsAndroid, Platform } from 'react-native'
import { onFrame } from '../../chat-front/src/chat/client'
import { getConfig } from '../../chat-front/src/chat/config'
import type { Frame } from '../../chat-front/src/chat/net/socket'
import { Alerts } from '../native'
import { words } from './words'

/** Hands over where the server is and the words of the notifications, in the language now chosen. */
export function configureAlerts(): void {
  const { api, ws } = getConfig()
  if (!api.length) return
  const w = words()
  Alerts.configure(
    JSON.stringify({
      apis: api,
      ws: ws.length ? ws : api.map((base) => base.replace(/^http/, 'ws') + '/ws'),
      origin: (globalThis as { location?: { origin: string } }).location?.origin ?? '',
      text: { on: w.alertsRunning, message: w.alertMessage, call: w.alertCall, callHint: w.alertCallHint, answer: w.alertAnswer, ignore: w.alertIgnore, missed: w.alertMissed, expired: w.alertExpired, statusKind: w.alertKindStatus, messagesKind: w.alertKindMessages, callsKind: w.alertKindCalls },
    }),
  )
}

/** The app is locked: listen. */
export function listen(): void {
  configureAlerts()
  Alerts.listen(true)
}

/** The app has its session again: stop listening, and act on a call that is still ringing. */
export async function resumeFromAlerts(): Promise<void> {
  const held = await Alerts.takeCall().catch(() => '[]')
  configureAlerts()
  Alerts.listen(false)
  for (const frame of JSON.parse(held) as Frame[]) await onFrame(frame)
}

/** Android 13 and later ask before an app may show notifications. */
export async function askToNotify(): Promise<void> {
  if (Number(Platform.Version) >= 33 && (await Alerts.enabled())) await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')
}
