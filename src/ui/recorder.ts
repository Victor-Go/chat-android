/** A voice message: the microphone's samples held in memory, then turned into the same MP3 the web page sends. */
import { PermissionsAndroid } from 'react-native'
import { encodeMp3, VOICE_SAMPLE_RATE } from '../../chat-front/src/chat/voice'
import { fromStd } from '../platform/bytes'
import { Audio, onNative } from '../native'

export interface Recording {
  elapsedMs(): number
  /** Stops and encodes. */
  finish(): Promise<{ mp3: Uint8Array; ms: number }>
  cancel(): void
}

export async function record(maxSec: number): Promise<Recording | null> {
  if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== 'granted') return null
  const pieces: Int16Array[] = []
  let count = 0
  const off = onNative<string>('chatAudioCapture', (data) => {
    if (count >= maxSec * VOICE_SAMPLE_RATE) return
    const bytes = fromStd(data)
    const piece = new Int16Array(bytes.buffer, 0, bytes.length >> 1)
    pieces.push(piece)
    count += piece.length
  })
  Audio.startCapture()
  const stop = () => {
    off()
    Audio.stopRelay()
  }
  return {
    elapsedMs: () => Math.min(maxSec * 1000, (count / VOICE_SAMPLE_RATE) * 1000),
    cancel: () => {
      stop()
      for (const p of pieces) p.fill(0)
    },
    async finish() {
      stop()
      const samples = new Float32Array(Math.min(count, maxSec * VOICE_SAMPLE_RATE))
      let at = 0
      for (const p of pieces) {
        for (let i = 0; i < p.length && at < samples.length; i++) samples[at++] = p[i] / 32768
        p.fill(0)
      }
      const ms = Math.round((samples.length / VOICE_SAMPLE_RATE) * 1000)
      return { mp3: await encodeMp3(samples), ms }
    },
  }
}
