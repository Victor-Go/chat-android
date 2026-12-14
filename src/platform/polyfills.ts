import 'react-native-url-polyfill/auto'
import { install } from 'react-native-quick-crypto'
import { registerGlobals } from 'react-native-webrtc'
import { Utf8Decoder } from './textDecoder'
import './browser'
import './socket'

// WebCrypto (`crypto.subtle`, `crypto.getRandomValues`) for the shared sources.
install()
// RTCPeerConnection, MediaStream and navigator.mediaDevices for calls.
registerGlobals()

const g = globalThis as { TextDecoder?: unknown }
try {
  new (g.TextDecoder as typeof TextDecoder)('utf-8', { fatal: true })
} catch {
  g.TextDecoder = Utf8Decoder
}
