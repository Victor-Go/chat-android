/**
 * A keyboard drawn by the app itself, laid out like the iOS English keyboard (letters, numbers, symbols; no emoji, no voice). What is
 * typed on it goes straight into the field and never through a keyboard app, which could record it. It writes only characters a
 * password may hold (validation.ts), apart from the shift state, so a password made here can always be typed here.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, Text, TextInput, View, useColorScheme, useWindowDimensions, type TextInputProps } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { create } from 'zustand'
import { useWords } from '../app/words'
import { KeySound, Shell } from '../native'
import { SmoothHeight } from './SmoothHeight'
import { LETTERS, NUMBERS, SYMBOLS } from './keyboardLayout'

/**
 * Which window a keyboard belongs to. A window of its own (a sheet, an overlay) is separate from the screen under it, so it shows
 * the keyboard itself, and only for the fields inside it.
 */
export const KeyboardScope = createContext('root')

/**
 * How much room the keyboard leaves under itself for the system's navigation bar. A window of its own (a sheet) reaches under the bar and
 * says so; the screen of the app is already kept clear of it, so there it is nothing.
 */
export const KeyboardInset = createContext(0)

/** What the keyboard on screen types into. */
export type KeyTarget = {
  scope: string
  /** A secret field: a screen reader must not say which key was pressed. */
  secure: boolean
  /** Whether the field takes this character: a key it would drop is shown dimmed and does nothing. */
  accepts(char: string): boolean
  /** The field has something to do on "go" (sign in); without it the key only puts the keyboard away. */
  submit?: () => void
  type(text: string): void
  back(): void
}

export const useKeyboard = create<{ target: KeyTarget | null }>(() => ({ target: null }))

const LIGHT = { bg: '#d2d5db', letter: '#ffffff', special: '#abb0bc', pressed: '#b7bcc7', text: '#000000', shadow: '#898a8d', pop: '#ffffff', popEdge: '#6c6c70' }
const DARK = { bg: '#1c1c1e', letter: '#4a4a4c', special: '#333335', pressed: '#636366', text: '#ffffff', shadow: '#000000', pop: '#6a6a6d', popEdge: '#a8a8ad' }
type Look = typeof LIGHT
const ACCENT = '#0a7aff'

const KEY_HEIGHT = 44
const ROW_GAP = 11
const GAP = 6
const PAD = 3

/** The height of the whole keyboard: four rows with the gaps between them, the padding, and the room under it for the system's bar. */
const boardHeight = (bottomInset: number) => 8 + 4 * KEY_HEIGHT + 3 * ROW_GAP + 8 + bottomInset

/** Shown at the bottom of a screen that has fields using it. Nothing while no such field is focused. */
export function SecureKeyboardHost() {
  const target = useKeyboard((st) => st.target)
  const scope = useContext(KeyboardScope)
  const bottomInset = useContext(KeyboardInset)
  const live = target && target.scope === scope ? target : null
  // The keyboard comes up and goes down, and what is above it makes room, smoothly. It stays drawn while it goes down.
  const [kept, setKept] = useState<KeyTarget | null>(null)
  useEffect(() => {
    if (live) setKept(live)
  }, [live])
  if (!kept) return null
  return (
    <SmoothHeight ms={300} open={!!live} fromZero to={boardHeight(bottomInset)} onClosed={() => setKept(null)}>
      <Board target={kept} />
    </SmoothHeight>
  )
}

type Page = 'letters' | 'numbers' | 'symbols'
type Shift = 'off' | 'once' | 'lock'

function Board({ target }: { target: KeyTarget }) {
  const w = useWords()
  const look = useColorScheme() === 'dark' ? DARK : LIGHT
  const { width } = useWindowDimensions()
  const bottomInset = useContext(KeyboardInset)
  const [page, setPage] = useState<Page>('letters')
  const [shift, setShift] = useState<Shift>('off')
  const lastShift = useRef(0)
  useEffect(() => KeySound.prepare(), [])
  // Each field starts on the letters, as on the phone's own keyboard.
  useEffect(() => {
    setPage('letters')
    setShift('off')
  }, [target])

  const key = (width - 2 * PAD - 9 * GAP) / 10
  const special = key * 1.3
  const groupGap = GAP * 2.5
  const wide = (width - 2 * PAD - 2 * special - 2 * groupGap - 4 * GAP) / 5
  const upper = page === 'letters' && shift !== 'off'
  const label = (c: string) => (upper ? c.toUpperCase() : c)
  const say = (c: string) => (target.secure ? w.kbKey : c)

  const type = (c: string) => {
    target.type(label(c))
    if (page === 'letters' && shift === 'once') setShift('off')
  }
  // Once: the next letter is a capital. Twice quickly: capitals until it is pressed again.
  const onShift = () => {
    const now = Date.now()
    setShift(shift === 'lock' ? 'off' : shift === 'off' ? 'once' : now - lastShift.current < 400 ? 'lock' : 'off')
    lastShift.current = now
  }

  const keys = (chars: string, size: number) =>
    Array.from(chars).map((c) => <Key key={c} look={look} text={label(c)} say={say(c)} width={size} pop sound="key" off={!target.accepts(label(c))} onDown={() => type(c)} />)
  const first = page === 'letters' ? LETTERS : page === 'numbers' ? NUMBERS : SYMBOLS

  return (
    <View style={{ backgroundColor: look.bg, paddingTop: 8, paddingBottom: 8 + bottomInset, paddingHorizontal: PAD, gap: ROW_GAP }}>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: GAP }}>{keys(first[0], key)}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: GAP }}>{keys(first[1], key)}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {page === 'letters' ? (
          <Key look={look} special text="" icon={<ShiftIcon state={shift} color={look.text} />} say={w.kbShift} width={special} active={shift !== 'off'} sound="modifier" onPress={onShift} />
        ) : (
          <Key look={look} special text={page === 'numbers' ? '#+=' : '123'} say={page === 'numbers' ? w.kbSymbols : w.kbNumbers} width={special} sound="modifier" onPress={() => setPage(page === 'numbers' ? 'symbols' : 'numbers')} />
        )}
        <View style={{ flexDirection: 'row', gap: GAP }}>{keys(first[2], page === 'letters' ? key : wide)}</View>
        <Back look={look} width={special} say={w.kbDelete} target={target} />
      </View>
      <View style={{ flexDirection: 'row', gap: GAP }}>
        <Key look={look} special text={page === 'letters' ? '123' : 'ABC'} say={page === 'letters' ? w.kbNumbers : w.kbLetters} width={key * 2.3} sound="modifier" onPress={() => setPage(page === 'letters' ? 'numbers' : 'letters')} />
        <Key look={look} text={w.kbSpace} say={w.kbSpace} fill small sound="modifier" off={!target.accepts(' ')} onDown={() => target.type(' ')} />
        <Key
          look={look}
          special={!target.submit}
          accent={!!target.submit}
          text={target.submit ? w.kbGo : w.kbDone}
          say={target.submit ? w.kbGo : w.kbDone}
          width={key * 2.3}
          small
          sound="modifier"
          onPress={() => (target.submit ? target.submit() : TextInput.State.blurTextInput(TextInput.State.currentlyFocusedInput()))}
        />
      </View>
    </View>
  )
}

/** The shift key as on iOS: an outline when off, solid for the next letter, solid over a bar for capitals until it is pressed again. */
function ShiftIcon({ state, color }: { state: Shift; color: string }) {
  const lock = state === 'lock'
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path
        d={lock ? 'M12 2.6 3.7 11.3h4.4v5.2h7.8v-5.2h4.4Z' : 'M12 3.4 3.7 12.4h4.4v6.6h7.8v-6.6h4.4Z'}
        fill={state === 'off' ? 'none' : color}
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      {lock ? <Rect x={8.1} y={19.3} width={7.8} height={2.4} rx={0.8} fill={color} /> : null}
    </Svg>
  )
}

type KeyProps = {
  look: Look
  text: string
  /** Drawn instead of the text. */
  icon?: ReactNode
  say: string
  width?: number
  fill?: boolean
  special?: boolean
  accent?: boolean
  active?: boolean
  small?: boolean
  pop?: boolean
  /** The field does not take what the key writes: dimmed, and nothing happens. */
  off?: boolean
  /** The click it makes as it is touched. */
  sound?: 'key' | 'modifier'
  /** The key writes as it is touched, as keyboards do. */
  onDown?: () => void
  onPress?: () => void
}

function Key({ look, text, icon, say, width, fill, special, accent, active, small, pop, off, sound, onDown, onPress }: KeyProps) {
  const [down, setDown] = useState(false)
  const bg = accent ? ACCENT : active ? look.letter : special ? look.special : look.letter
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say}
      accessibilityState={{ disabled: !!off }}
      disabled={off}
      onPressIn={() => {
        setDown(true)
        if (sound) KeySound.play(sound)
        onDown?.()
      }}
      onPressOut={() => setDown(false)}
      onPress={onPress}
      style={{ width, flex: fill ? 1 : undefined, height: KEY_HEIGHT, borderRadius: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: down && !pop ? look.pressed : bg, borderBottomWidth: 1, borderColor: look.shadow, opacity: off ? 0.3 : 1 }}
    >
      {icon ?? <Text style={{ color: accent ? '#ffffff' : look.text, fontSize: small ? 16 : special ? 18 : 22, includeFontPadding: false }}>{text}</Text>}
      {pop && down ? (
        // Above the key, not on it, with an edge and a deep shadow, so that it is not taken for a key of the row.
        <View style={{ position: 'absolute', bottom: KEY_HEIGHT + 4, minWidth: (width ?? 32) + 28, height: 60, borderRadius: 10, backgroundColor: look.pop, alignItems: 'center', justifyContent: 'center', elevation: 24, shadowColor: '#000000', borderWidth: 1.5, borderColor: look.popEdge }}>
          <Text style={{ color: look.text, fontSize: 32, includeFontPadding: false }}>{text}</Text>
        </View>
      ) : null}
    </Pressable>
  )
}

/** Deletes at once, and again and again while it is held. */
function Back({ look, width, say, target }: { look: Look; width: number; say: string; target: KeyTarget }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stop = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stop, [])
  const start = () => {
    KeySound.play('delete')
    target.back()
    let delay = 400
    const tick = () => {
      const d = delay
      delay = 60
      timer.current = setTimeout(() => {
        KeySound.play('delete')
        target.back()
        tick()
      }, d)
    }
    stop()
    tick()
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say}
      onPressIn={start}
      onPressOut={stop}
      style={({ pressed }) => ({ width, height: KEY_HEIGHT, borderRadius: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? look.letter : look.special, borderBottomWidth: 1, borderColor: look.shadow })}
    >
      <Text style={{ color: look.text, fontSize: 20, includeFontPadding: false }}>⌫</Text>
    </Pressable>
  )
}

/**
 * A text field that is typed on with the keyboard above and never opens the phone's own. The cursor is kept here (`pos`), so that a key
 * writes where the cursor is. The field answers each change of its text with a report of where it thinks the cursor is, and those
 * reports can come after the next key; for a moment after an edit of ours they are therefore not believed.
 */
export function OwnKeyboardInput({ value = '', onChangeText, onSubmitEditing, onFocus, onBlur, maxLength, secureTextEntry, accepts, ...rest }: TextInputProps & { accepts?: (char: string) => boolean }) {
  const scope = useContext(KeyboardScope)
  const pos = useRef({ start: value.length, end: value.length })
  const quietUntil = useRef(0)
  const [sel, setSel] = useState(pos.current)
  const live = useRef({ value, onChangeText, onSubmitEditing, maxLength, secureTextEntry, accepts })
  live.current = { value, onChangeText, onSubmitEditing, maxLength, secureTextEntry, accepts }

  const move = (caret: number) => {
    pos.current = { start: caret, end: caret }
    quietUntil.current = Date.now() + 250
    setSel(pos.current)
  }
  // Where the selection is in the text as it is now (the parent may have changed or refused what was typed).
  const range = () => {
    const length = live.current.value.length
    const a = Math.min(pos.current.start, length)
    const b = Math.min(pos.current.end, length)
    return { from: Math.min(a, b), to: Math.max(a, b) }
  }

  const [target] = useState<KeyTarget>(() => ({
    scope,
    get secure() {
      return !!live.current.secureTextEntry
    },
    get submit() {
      return live.current.onSubmitEditing ? () => live.current.onSubmitEditing?.(undefined as never) : undefined
    },
    accepts(char) {
      return live.current.accepts?.(char) ?? true
    },
    type(text) {
      if (!(live.current.accepts?.(text) ?? true)) return
      const { from, to } = range()
      const v = live.current.value
      const next = v.slice(0, from) + text + v.slice(to)
      const max = live.current.maxLength
      if (max && Array.from(next).length > max) return
      live.current.onChangeText?.(next)
      move(from + text.length)
    },
    back() {
      const { from, to } = range()
      const v = live.current.value
      let start = from
      if (from === to) {
        if (from === 0) return
        // A pasted emoji is two UTF-16 units.
        start = from - (from >= 2 && /[\udc00-\udfff]/.test(v[from - 1]) ? 2 : 1)
      }
      live.current.onChangeText?.(v.slice(0, start) + v.slice(to))
      move(start)
    },
  }))

  useEffect(() => () => {
    if (useKeyboard.getState().target === target) useKeyboard.setState({ target: null })
  }, [target])

  return (
    <TextInput
      {...rest}
      value={value}
      secureTextEntry={secureTextEntry}
      maxLength={maxLength}
      selection={{ start: Math.min(sel.start, value.length), end: Math.min(sel.end, value.length) }}
      onSelectionChange={(e) => {
        if (Date.now() < quietUntil.current) return
        pos.current = e.nativeEvent.selection
        setSel(e.nativeEvent.selection)
      }}
      showSoftInputOnFocus={false}
      onChangeText={onChangeText}
      onFocus={(e) => {
        useKeyboard.setState({ target })
        // The phone's own keyboard, left open by the field before this one, goes.
        Shell.hideKeyboard()
        onFocus?.(e)
      }}
      onBlur={(e) => {
        if (useKeyboard.getState().target === target) useKeyboard.setState({ target: null })
        onBlur?.(e)
      }}
      onSubmitEditing={onSubmitEditing}
    />
  )
}
