/** `chat/sound.ts` with the phone's own tones. */
import { Audio } from '../native'

export function armSound(): void {}
export function startRinging(): void {
  Audio.tone('ring')
}
export function stopRinging(): void {
  Audio.tone('none')
}
export function startRingback(): void {
  Audio.tone('ringback')
}
export function stopRingback(): void {
  Audio.tone('none')
}
export function playChime(): void {
  Audio.tone('chime')
}
