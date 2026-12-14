import 'react-native-url-polyfill/auto'
import debug from 'debug'
import { install } from 'react-native-quick-crypto'
import { registerGlobals } from 'react-native-webrtc'
import { keepAddresses } from './fetch'
import { Utf8Decoder } from './textDecoder'
import './browser'
import './socket'

// Signed file addresses must reach the storage as they are (fetch.ts).
globalThis.fetch = keepAddresses(globalThis.fetch)
// WebCrypto (`crypto.subtle`, `crypto.getRandomValues`) for the shared sources.
install()
// RTCPeerConnection, MediaStream and navigator.mediaDevices for calls.
registerGlobals()
// The WebRTC library prints what it negotiates (addresses among it) into the system log unless told not to.
debug.disable()

const g = globalThis as { TextDecoder?: unknown }
try {
  new (g.TextDecoder as typeof TextDecoder)('utf-8', { fatal: true })
} catch {
  g.TextDecoder = Utf8Decoder
}
