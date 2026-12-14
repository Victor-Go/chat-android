/**
 * Times and dates in the app's language. The engine on the phone does not follow the locale and options the web page's formatting
 * asks for, so they are written out here the way the page shows them.
 *
 * Nothing here uses the engine's own local time: it reads the time zone once, at the start, and keeps it after the phone has moved.
 * A moment is shifted by the phone's offset of now and then read as if it were UTC.
 */
import type { Lang } from '../../chat-front/src/chat/i18n'
import { useLangStore } from '../../chat-front/src/chat/lang'
import { Shell } from '../native'

const two = (n: number) => String(n).padStart(2, '0')
const now = (): Lang => useLangStore.getState().lang
const local = (ms: number): Date => new Date(ms + Shell.utcOffset(ms))
const key = (d: Date): string => `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`

/** The same for every moment of one day where the phone is. */
export const dayKey = (ms: number): string => key(local(ms))

export function clock(ms: number, lang: Lang = now()): string {
  const d = local(ms)
  const h = d.getUTCHours()
  if (lang === 'zh') return `${two(h)}:${two(d.getUTCMinutes())}`
  return `${two(h % 12 || 12)}:${two(d.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`
}

export function date(ms: number, lang: Lang = now()): string {
  const d = local(ms)
  const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]
  return lang === 'zh' ? `${y}/${m}/${day}` : `${m}/${day}/${y}`
}

export const dateTime = (ms: number): string => `${date(ms)} ${clock(ms)}`

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** The line between two days of a conversation. */
export function dayLine(ms: number, at: number, lang: Lang, labels: { today: string; yesterday: string }): string {
  if (dayKey(ms) === dayKey(at)) return labels.today
  const before = local(at)
  before.setUTCDate(before.getUTCDate() - 1)
  if (dayKey(ms) === key(before)) return labels.yesterday
  const d = local(ms)
  return lang === 'zh'
    ? `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日周${'日一二三四五六'[d.getUTCDay()]}`
    : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}
