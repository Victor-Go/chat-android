/**
 * A keyboard drawn by the app itself, laid out like the iOS English keyboard (letters, numbers, symbols; no emoji, no voice). What is
 * typed on it goes straight into the field and never through a keyboard app, which could record it. It writes only characters a
 * password may hold (validation.ts), apart from the shift state, so a password made here can always be typed here.
 */
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View, useColorScheme, useWindowDimensions, type TextInputProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { create } from 'zustand'
import { useWords } from '../app/words'
import { LETTERS, NUMBERS, SYMBOLS } from './keyboardLayout'

/** What the keyboard on screen types into. */
export type KeyTarget = {
  /** A secret field: a screen reader must not say which key was pressed. */
  secure: boolean
  /** The field has something to do on "go" (sign in); without it the key only puts the keyboard away. */
  submit?: () => void
  type(text: string): void
  back(): void
}

export const useKeyboard = create<{ target: KeyTarget | null }>(() => ({ target: null }))

const LIGHT = { bg: '#d2d5db', letter: '#ffffff', special: '#abb0bc', pressed: '#b7bcc7', text: '#000000', shadow: '#898a8d', pop: '#ffffff' }
const DARK = { bg: '#1c1c1e', letter: '#4a4a4c', special: '#333335', pressed: '#636366', text: '#ffffff', shadow: '#000000', pop: '#636366' }
type Look = typeof LIGHT
const ACCENT = '#0a7aff'

const KEY_HEIGHT = 44
const ROW_GAP = 11
const GAP = 6
const PAD = 3

/** Shown at the bottom of a screen that has fields using it. Nothing while no such field is focused. */
export function SecureKeyboardHost() {
  const target = useKeyboard((st) => st.target)
  return target ? <Board target={target} /> : null
}

type Page = 'letters' | 'numbers' | 'symbols'
type Shift = 'off' | 'once' | 'lock'

function Board({ target }: { target: KeyTarget }) {
  const w = useWords()
  const look = useColorScheme() === 'dark' ? DARK : LIGHT
  const { width } = useWindowDimensions()
  const inset = useSafeAreaInsets()
  const [page, setPage] = useState<Page>('letters')
  const [shift, setShift] = useState<Shift>('off')
  const lastShift = useRef(0)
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

  const keys = (chars: string, size: number) => Array.from(chars).map((c) => <Key key={c} look={look} text={label(c)} say={say(c)} width={size} pop onDown={() => type(c)} />)
  const first = page === 'letters' ? LETTERS : page === 'numbers' ? NUMBERS : SYMBOLS

  return (
    <View style={{ backgroundColor: look.bg, paddingTop: 8, paddingBottom: 8 + inset.bottom, paddingHorizontal: PAD, gap: ROW_GAP }}>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: GAP }}>{keys(first[0], key)}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: GAP }}>{keys(first[1], key)}</View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {page === 'letters' ? (
          <Key look={look} special text={shift === 'lock' ? '⇪' : '⇧'} say={w.kbShift} width={special} active={shift !== 'off'} onPress={onShift} />
        ) : (
          <Key look={look} special text={page === 'numbers' ? '#+=' : '123'} say={page === 'numbers' ? w.kbSymbols : w.kbNumbers} width={special} onPress={() => setPage(page === 'numbers' ? 'symbols' : 'numbers')} />
        )}
        <View style={{ flexDirection: 'row', gap: GAP }}>{keys(first[2], page === 'letters' ? key : wide)}</View>
        <Back look={look} width={special} say={w.kbDelete} target={target} />
      </View>
      <View style={{ flexDirection: 'row', gap: GAP }}>
        <Key look={look} special text={page === 'letters' ? '123' : 'ABC'} say={page === 'letters' ? w.kbNumbers : w.kbLetters} width={key * 2.3} onPress={() => setPage(page === 'letters' ? 'numbers' : 'letters')} />
        <Key look={look} text={w.kbSpace} say={w.kbSpace} fill small onDown={() => target.type(' ')} />
        <Key
          look={look}
          special={!target.submit}
          accent={!!target.submit}
          text={target.submit ? w.kbGo : w.kbDone}
          say={target.submit ? w.kbGo : w.kbDone}
          width={key * 2.3}
          small
          onPress={() => (target.submit ? target.submit() : TextInput.State.blurTextInput(TextInput.State.currentlyFocusedInput()))}
        />
      </View>
    </View>
  )
}

type KeyProps = {
  look: Look
  text: string
  say: string
  width?: number
  fill?: boolean
  special?: boolean
  accent?: boolean
  active?: boolean
  small?: boolean
  pop?: boolean
  /** The key writes as it is touched, as keyboards do. */
  onDown?: () => void
  onPress?: () => void
}

function Key({ look, text, say, width, fill, special, accent, active, small, pop, onDown, onPress }: KeyProps) {
  const [down, setDown] = useState(false)
  const bg = accent ? ACCENT : active ? look.letter : special ? look.special : look.letter
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say}
      onPressIn={() => {
        setDown(true)
        onDown?.()
      }}
      onPressOut={() => setDown(false)}
      onPress={onPress}
      style={{ width, flex: fill ? 1 : undefined, height: KEY_HEIGHT, borderRadius: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: down && !pop ? look.pressed : bg, borderBottomWidth: 1, borderColor: look.shadow }}
    >
      <Text style={{ color: accent ? '#ffffff' : look.text, fontSize: small ? 16 : special ? 18 : 22, includeFontPadding: false }}>{text}</Text>
      {pop && down ? (
        <View style={{ position: 'absolute', bottom: KEY_HEIGHT - 6, minWidth: (width ?? 32) + 24, height: 56, borderRadius: 8, backgroundColor: look.pop, alignItems: 'center', justifyContent: 'center', elevation: 8, borderBottomWidth: 1, borderColor: look.shadow }}>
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
    target.back()
    let delay = 400
    const tick = () => {
      const d = delay
      delay = 60
      timer.current = setTimeout(() => {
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
 * A text field that is typed on with the keyboard above and never opens the phone's own. The cursor and the selection are kept here,
 * so that a key writes where the cursor is.
 */
export function OwnKeyboardInput({ value = '', onChangeText, onSubmitEditing, onFocus, onBlur, maxLength, secureTextEntry, ...rest }: TextInputProps) {
  const [sel, setSel] = useState({ start: value.length, end: value.length })
  const live = useRef({ value, sel, onChangeText, onSubmitEditing, maxLength, secureTextEntry })
  live.current = { value, sel, onChangeText, onSubmitEditing, maxLength, secureTextEntry }
  const caret = useRef(0)

  // Where the cursor goes once the parent has taken the new text (it may have changed it, or refused it).
  const settle = () =>
    setTimeout(() => {
      const c = Math.min(caret.current, live.current.value.length)
      setSel({ start: c, end: c })
    }, 0)

  const [target] = useState<KeyTarget>(() => ({
    get secure() {
      return !!live.current.secureTextEntry
    },
    get submit() {
      return live.current.onSubmitEditing ? () => live.current.onSubmitEditing?.(undefined as never) : undefined
    },
    type(text) {
      const { value: v, sel: s, maxLength: max } = live.current
      const from = Math.min(s.start, s.end)
      const next = v.slice(0, from) + text + v.slice(Math.max(s.start, s.end))
      if (max && Array.from(next).length > max) return
      caret.current = from + text.length
      live.current.onChangeText?.(next)
      settle()
    },
    back() {
      const { value: v, sel: s } = live.current
      const from = Math.min(s.start, s.end)
      const to = Math.max(s.start, s.end)
      let start = from
      if (from === to) {
        if (from === 0) return
        // A pasted emoji is two UTF-16 units.
        start = from - (from >= 2 && /[\udc00-\udfff]/.test(v[from - 1]) ? 2 : 1)
      }
      caret.current = start
      live.current.onChangeText?.(v.slice(0, start) + v.slice(to))
      settle()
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
      selection={sel}
      onSelectionChange={(e) => setSel(e.nativeEvent.selection)}
      showSoftInputOnFocus={false}
      onChangeText={onChangeText}
      onFocus={(e) => {
        useKeyboard.setState({ target })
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
