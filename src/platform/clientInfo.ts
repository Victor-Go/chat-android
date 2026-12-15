/**
 * What the app says about itself at a sign-in, in place of the shared module of the same name (chat-front/src/chat/clientInfo.ts).
 * Only what React Native tells without any permission; the server checks and cuts every value.
 */
import { Dimensions, Platform } from 'react-native'
import type { ClientInfo } from '../../chat-front/src/chat/clientInfo'
import { version } from '../../package.json'

export function clientInfo(): ClientInfo {
  const { width, height } = Dimensions.get('screen')
  const { Release, Model } = Platform.constants as { Release?: string; Model?: string }
  return {
    type: 'android',
    version,
    lang: navigator.languages[0] ?? '',
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${Math.round(width)}x${Math.round(height)}`,
    os: Release,
    model: Model,
  }
}
