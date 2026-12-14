/** The colours, light and dark. The phone's own setting chooses, as the web page follows the browser's. */
import { Appearance, StyleSheet } from 'react-native'

const LIGHT = {
  bg: '#f2f2f7',
  card: '#ffffff',
  text: '#111114',
  dim: '#6e6e73',
  line: '#d9d9de',
  accent: '#0a7aff',
  onAccent: '#ffffff',
  danger: '#d70015',
  ok: '#1d8a4e',
  mine: '#cfe6ff',
  theirs: '#ffffff',
  mineText: '#111114',
  mineAccent: '#0a7aff',
  popup: '#ffffff',
  admin: '#1d6fe0',
  owner: '#d99a0b',
  tag: '#2e7d4f',
}

type Palette = typeof LIGHT

/** The chats, in the web page's dark colours. */
const DARK: Palette = {
  ...LIGHT,
  bg: '#0e1621',
  card: '#17212b',
  text: '#f5f5f5',
  dim: '#8b9aa8',
  line: '#243242',
  accent: '#4da3f5',
  onAccent: '#0b1220',
  danger: '#ff6b74',
  ok: '#4cc38a',
  mine: '#4da3f5',
  theirs: '#17212b',
  mineText: '#0b1220',
  mineAccent: '#0b1220',
  popup: '#000000',
  owner: '#f2b632',
}

/** "Me" and "Management" are black with grey groups there, as settings pages are. */
const DARK_SETTINGS: Palette = { ...DARK, bg: '#000000', card: '#1c1c1e', text: '#ffffff', dim: '#98989f', line: '#38383a' }

let current: Palette = Appearance.getColorScheme() === 'dark' ? DARK : LIGHT

/** The colours in use. Read them while drawing, never into a constant: they change with the phone's setting. */
export const C: Palette = { ...current }

/** Called by the root before anything under it is drawn. */
export function applyTheme(dark: boolean, settings: boolean) {
  current = !dark ? LIGHT : settings ? DARK_SETTINGS : DARK
  Object.assign(C, current)
}

/** A style sheet that follows the colours: made once for each set of them. */
export function themed<T extends Parameters<typeof StyleSheet.create>[0]>(make: () => T): T {
  const made = new Map<Palette, object>()
  const sheet = (): object => {
    let now = made.get(current)
    if (!now) made.set(current, (now = StyleSheet.create(make())))
    return now
  }
  return new Proxy({}, { get: (_, key) => Reflect.get(sheet(), key) }) as T
}
