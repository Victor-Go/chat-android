/** `chat/net/relayAudio.ts` with the phone's recorder and player; the pieces, the silence rule and the codec are the web page's. */
import { createChunker, decodeAdpcm, fromBase64, RELAY_RATE, toBase64, type RelayAudio } from '../../chat-front/src/chat/net/relayAudio'
import { Audio, onNative } from '../native'

export * from '../../chat-front/src/chat/net/relayAudio'

export const relayAudio: RelayAudio = {
  supported: () => true,
  prime() {},
  resume() {},
  capture(_mic, onChunk) {
    const chunker = createChunker(RELAY_RATE, onChunk)
    let muted = false
    const off = onNative<string>('chatAudioCapture', (data) => {
      const bytes = fromBase64(data)
      const samples = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
      // The call's mute switches the microphone track off; this recorder is its own, so it follows the track.
      muted = !_mic.getAudioTracks().some((t) => t.enabled)
      chunker.push(muted ? new Float32Array(samples.length) : Float32Array.from(samples, (v) => v / 32768))
    })
    Audio.startCapture()
    return {
      force: () => chunker.force(),
      stop() {
        off()
        Audio.stopRelay()
      },
    }
  },
  player() {
    let closed = false
    return {
      stream: null,
      push(data) {
        if (closed) return
        const pcm = decodeAdpcm(fromBase64(data))
        if (pcm.length) Audio.play(toBase64(new Uint8Array(pcm.buffer)))
      },
      close() {
        closed = true
      },
    }
  },
}
