/**
 * Times and dates in the app's language. The engine on the phone does not follow the locale and options the web page's formatting
 * asks for, so they are written out here the way the page shows them.
 */
import { dayKey } from '../../chat-front/src/chat/format'
import type { Lang } from '../../chat-front/src/chat/i18n'
import { useLangStore } from '../../chat-front/src/chat/lang'

const two = (n: number) => String(n).padStart(2, '0')
const now = (): Lang => useLangStore.getState().lang

export function clock(ms: number, lang: Lang = now()): string {
  const d = new Date(ms)
  if (lang === 'zh') return `${two(d.getHours())}:${two(d.getMinutes())}`
  return `${two(d.getHours() % 12 || 12)}:${two(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`
}

export function date(ms: number, lang: Lang = now()): string {
  const d = new Date(ms)
  return lang === 'zh' ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}` : `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`
}

export const dateTime = (ms: number): string => `${date(ms)} ${clock(ms)}`

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** The line between two days of a conversation. */
export function dayLine(ms: number, at: number, lang: Lang, labels: { today: string; yesterday: string }): string {
  if (dayKey(ms) === dayKey(at)) return labels.today
  const before = new Date(at)
  before.setDate(before.getDate() - 1)
  if (dayKey(ms) === dayKey(before.getTime())) return labels.yesterday
  const d = new Date(ms)
  return lang === 'zh'
    ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日周${'日一二三四五六'[d.getDay()]}`
    : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}
