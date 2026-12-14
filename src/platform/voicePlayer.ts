/** `chat/voicePlayer.ts` with the phone's player: the recording stays in memory. */
import { useSyncExternalStore } from 'react'
import { Audio, onNative } from '../native'
import { toStd } from './bytes'

let playing: string | null = null
const listeners = new Set<() => void>()
const setPlaying = (key: string | null) => {
  if (playing === key) return
  playing = key
  listeners.forEach((l) => l())
}

onNative('chatClipEnd', () => setPlaying(null))

export function stopVoice(): void {
  Audio.stopClip()
  setPlaying(null)
}

export function stopVoiceIf(key: string): void {
  if (playing === key) stopVoice()
}

export async function playVoice(key: string, mp3: Uint8Array): Promise<void> {
  stopVoice()
  setPlaying(key)
  try {
    await Audio.playClip(toStd(mp3))
  } catch (e) {
    if (playing === key) setPlaying(null)
    throw e
  }
}

export const playingKey = (): string | null => playing

export function usePlayingVoice(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => playing,
  )
}
