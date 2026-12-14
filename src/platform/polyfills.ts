import { install } from 'react-native-quick-crypto'
import { Utf8Decoder } from './textDecoder'

// WebCrypto (`crypto.subtle`, `crypto.getRandomValues`) for the shared sources.
install()

const g = globalThis as { TextDecoder?: unknown }
try {
  new (g.TextDecoder as typeof TextDecoder)('utf-8', { fatal: true })
} catch {
  g.TextDecoder = Utf8Decoder
}
