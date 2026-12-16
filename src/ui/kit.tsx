/** The few building blocks every screen uses. */
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type ModalProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SvgXml } from 'react-native-svg'
import { create } from 'zustand'
import { Icon, type IconName } from './icons'
import { PageContext, PageOverlay } from './pages'
import { SmoothHeight } from './SmoothHeight'
import { KeyboardInset, KeyboardScope, OwnKeyboardInput, SecureKeyboardHost, useKeyboard } from './SecureKeyboard'
import { C, themed } from './theme'
import { touched } from '../app/lock'
import { avatarUri, OFFICIAL_ID } from '../../chat-front/src/chat/avatar'
import { appMessages } from '../../chat-front/src/chat/i18nApp'
import { useLangStore } from '../../chat-front/src/chat/lang'
import { messages } from '../../chat-front/src/chat/i18n'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { words } from '../app/words'
import { badgeOf, useChat } from '../../chat-front/src/chat/store'

export { C }

export const useA = () => appMessages[useLangStore((s) => s.lang)]
export const a = () => appMessages[useLangStore.getState().lang]

/** The web page's text for a failed request. */
export const errorText = (e: unknown): string => {
  if (e instanceof ApiError && e.code === 'protocol_unsupported') return words().protocol_unsupported
  const errors = a().errors as Record<string, string>
  return errors[e instanceof ApiError ? e.code : 'internal'] ?? errors.internal
}

export const s = themed(() => ({
  screen: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 8, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  headerTitle: { flex: 1, paddingHorizontal: 6 },
  title: { fontSize: 18, fontWeight: '600', color: C.text },
  headerButton: { paddingHorizontal: 10, paddingVertical: 8 },
  headerButtonText: { color: C.accent, fontSize: 16 },
  tile: { width: 29, height: 29, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  body: { padding: 14, gap: 10 },
  button: { backgroundColor: C.accent, borderRadius: 10, minHeight: 46, paddingVertical: 8, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  buttonPlain: { backgroundColor: 'transparent', minHeight: 40 },
  buttonDanger: { backgroundColor: C.danger },
  buttonText: { color: C.onAccent, fontSize: 16, fontWeight: '600', textAlign: 'center', includeFontPadding: false },
  input: { backgroundColor: C.card, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.text },
  label: { color: C.dim, fontSize: 13, marginBottom: 4 },
  hint: { color: C.dim, fontSize: 13, lineHeight: 18 },
  error: { color: C.danger, fontSize: 14 },
  group: { backgroundColor: C.card, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line, minHeight: 52 },
  rowText: { fontSize: 16, color: C.text },
  section: { color: C.dim, fontSize: 13, marginTop: 8, marginLeft: 4 },
  badge: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  badgeText: { color: '#fff', fontSize: 11, lineHeight: 15, fontWeight: '600', includeFontPadding: false, textAlignVertical: 'center' },
  unread: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: C.dim, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  segment: { flex: 1, paddingHorizontal: 4 },
  veil: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: C.card, borderRadius: 14, padding: 16, gap: 10, maxHeight: '85%' },
  toast: { position: 'absolute', left: 20, right: 20, bottom: 90, backgroundColor: 'rgba(20,20,24,0.92)', borderRadius: 10, padding: 12 },
}))

export function Button({ title, onPress, kind, disabled, busy, style }: { title: string; onPress: () => void; kind?: 'plain' | 'danger'; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.button, kind === 'plain' && s.buttonPlain, kind === 'danger' && s.buttonDanger, (disabled || busy || pressed) && { opacity: 0.5 }, style]}
    >
      {busy ? <ActivityIndicator color={kind === 'plain' ? C.accent : kind === 'danger' ? '#fff' : C.onAccent} /> : <Text style={[s.buttonText, kind === 'danger' && { color: '#fff' }, kind === 'plain' && { color: C.accent }]}>{title}</Text>}
    </Pressable>
  )
}

/**
 * A text field. Nothing typed here is offered to autofill, the keyboard's memory or a password manager. With `keyboard` it is typed on
 * the app's own keyboard (SecureKeyboardHost, which the screen must show) and the phone's keyboard never opens for it.
 */
const msgs = () => messages[useLangStore.getState().lang]

export function Field({ label, style, onChangeText, keyboard, accepts, ...props }: TextInputProps & { label?: string; keyboard?: boolean; accepts?: (char: string) => boolean }) {
  const Input = (keyboard ? OwnKeyboardInput : TextInput) as typeof OwnKeyboardInput
  // A password field has an eye at its end, as on the web page.
  const [shown, setShown] = useState(false)
  const secure = !!props.secureTextEntry
  return (
    <View>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View>
      <Input
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        spellCheck={false}
        placeholderTextColor={C.dim}
        {...props}
        secureTextEntry={secure && !shown}
        // The keys of the app's keyboard that this field would drop are dimmed.
        accepts={keyboard ? accepts : undefined}
        onFocus={(e) => {
          // A field that opens the phone's own keyboard takes the app's away.
          if (!keyboard) useKeyboard.setState({ target: null })
          props.onFocus?.(e)
        }}
        // Typing is use: the on-screen keyboard's touches never reach the app's views.
        onChangeText={(t) => {
          touched()
          onChangeText?.(t)
        }}
        style={[s.input, style, secure && { paddingRight: 48 }]}
      />
      {secure ? (
        <Pressable accessibilityRole="button" accessibilityLabel={shown ? msgs().hide : msgs().show} onPress={() => setShown(!shown)} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={shown ? 'eyeOff' : 'eye'} size={20} color={C.dim} />
        </Pressable>
      ) : null}
      </View>
    </View>
  )
}

export function Header({ title, back, backIcon = 'chevronLeft', children }: { title: ReactNode; back?: () => void; backIcon?: IconName; children?: ReactNode }) {
  // The button that takes the page back does it the way the swipe does: the page slides off to the right.
  const page = useContext(PageContext)
  return (
    <View style={s.header}>
      {back ? <HeaderButton title={a().back} icon={backIcon} onPress={page && page.owns(back) ? page.dismiss : back} /> : null}
      <View style={s.headerTitle}>{typeof title === 'string' ? <Name text={title} style={s.title} /> : title}</View>
      {children}
    </View>
  )
}

/** A button of a header: words, or one of the web page's icons (the words then name it for a screen reader). */
export const HeaderButton = ({ title, onPress, icon, danger }: { title: string; onPress: () => void; icon?: IconName; danger?: boolean }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={s.headerButton}>
    {icon ? <Icon name={icon} size={24} color={danger ? C.danger : C.accent} /> : <Text style={[s.headerButtonText, danger && { color: C.danger }]}>{title}</Text>}
  </Pressable>
)

/** A row of a menu, as on the web page: a coloured square with an icon, the words, what is set now, and an arrow into it. */
export function MenuRow({ icon, color, title, value, onPress, danger }: { icon: IconName; color: string; title: string; value?: string; onPress?: () => void; danger?: boolean }) {
  return (
    <Row onPress={onPress}>
      <View style={[s.tile, { backgroundColor: color }]}>
        <Icon name={icon} size={18} color="#fff" />
      </View>
      <Text style={[s.rowText, { flex: 1 }, danger && { color: C.danger }]}>{title}</Text>
      {value !== undefined ? <Text style={{ color: C.dim, fontSize: 15 }}>{value}</Text> : null}
      {onPress ? <Icon name="chevronRight" size={18} color={C.dim} /> : null}
    </Row>
  )
}

export function Row({ children, onPress, onLongPress }: { children: ReactNode; onPress?: () => void; onLongPress?: () => void }) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [s.row, pressed && onPress && { backgroundColor: C.bg }]}>
      {children}
    </Pressable>
  )
}

/** A name is never shortened: one that does not fit scrolls (the server's docs, display-rules.md). */
export function Name({ text, style, center }: { text: string; style?: StyleProp<TextStyle>; center?: boolean }) {
  const [box, setBox] = useState(0)
  const [full, setFull] = useState(0)
  const x = useRef(new Animated.Value(0)).current
  const over = Math.max(0, full - box)
  useEffect(() => {
    x.setValue(0)
    if (over <= 1) return
    const ms = over * 30
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1200),
        Animated.timing(x, { toValue: -over, duration: ms, easing: Easing.linear, useNativeDriver: true }),
        Animated.delay(1200),
        Animated.timing(x, { toValue: 0, duration: ms, easing: Easing.linear, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [over, x])
  return (
    <View style={{ overflow: 'hidden', alignSelf: 'stretch' }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={center && { flexGrow: 1, justifyContent: 'center' }}>
        <Animated.Text numberOfLines={1} onLayout={(e) => setFull(e.nativeEvent.layout.width)} style={[s.rowText, style, { transform: [{ translateX: x }] }]}>
          {text}
        </Animated.Text>
      </ScrollView>
    </View>
  )
}

/** The gold ring of the person in charge: bands of light and dark gold that turn, behind the picture. */
function GoldRing({ size }: { size: number }) {
  const turn = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 3000, easing: Easing.linear, useNativeDriver: true }))
    loop.start()
    return () => loop.stop()
  }, [turn])
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  return (
    <Animated.View style={{ position: 'absolute', width: size, height: size, transform: [{ rotate }] }}>
      <SvgXml width={size} height={size} xml={GOLD} />
    </Animated.View>
  )
}

const GOLD =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a5a00"/><stop offset="0.3" stop-color="#e8b923"/><stop offset="0.5" stop-color="#fff3b8"/><stop offset="0.7" stop-color="#e8b923"/><stop offset="1" stop-color="#8a5a00"/></linearGradient></defs><circle cx="1" cy="1" r="1" fill="url(#g)"/></svg>'

/** Every avatar wears a ring, as on the web page: the theme's blue, gold for an administrator. The official channel wears none. */
export function Avatar({ userId, size = 40, role }: { userId: string; size?: number; role?: string }) {
  const badge = useChat((st) => badgeOf(st.admins, userId, role))
  const uri = avatarUri(userId)
  const xml = decodeURIComponent(uri.slice(uri.indexOf(',') + 1))
  const big = size >= 60
  if (badge === 'owner') {
    const ring = big ? 3 : 2
    return (
      <View style={[{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', padding: ring }, styles.glow]}>
        <View style={{ position: 'absolute', top: 0, left: 0 }}>
          <GoldRing size={size} />
        </View>
        <View style={{ flex: 1, borderRadius: size / 2, overflow: 'hidden' }}>
          <SvgXml xml={xml} width="100%" height="100%" />
        </View>
      </View>
    )
  }
  const ring = userId === OFFICIAL_ID ? 0 : big ? 3 : 2
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', borderWidth: ring, borderColor: badge === 'none' ? C.accent : C.owner }}>
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  )
}

export function TitleBadge({ userId, role }: { userId: string; role?: string }) {
  const badge = useChat((st) => badgeOf(st.admins, userId, role))
  const text = useA()
  if (badge === 'none') return null
  return (
    <View style={[s.badge, { backgroundColor: badge === 'owner' ? C.owner : C.admin }]}>
      <Text style={s.badgeText}>{badge === 'owner' ? text.ownerTitleBadge : text.adminBadge}</Text>
    </View>
  )
}

/** A message of my own: a tick once it is sent, an eye once it is read (the web page's icons). */
export const Delivery = ({ read, label }: { read: boolean; label: string }) => (
  <View accessible accessibilityLabel={label}>
    <Icon name={read ? 'eye' : 'check'} size={14} color={C.dim} />
  </View>
)

export const Tag = ({ text }: { text: string }) => (
  <View style={[s.badge, { backgroundColor: C.tag }]}>
    <Text style={s.badgeText}>{text}</Text>
  </View>
)

export const Unread = ({ n, mention }: { n: number; mention?: boolean }) =>
  n > 0 ? (
    <View style={[s.unread, mention && { backgroundColor: C.danger }]}>
      <Text style={s.badgeText}>{n > 99 ? '99+' : n}</Text>
    </View>
  ) : null

/** A page or panel over the app. Its touches never reach the app's root view, so it counts them as use itself. */
export function Overlay({ children, color = C.card, swipe = true, ...props }: Omit<ModalProps, 'visible'> & { color?: string; swipe?: boolean }) {
  const closer = props.onRequestClose as (() => void) | undefined
  // A page that can be left is a layer of the app's own window (pages.tsx), so that the page beneath can move with it. Anything else
  // (a call) is a window of its own.
  if (swipe && closer) return <PageOverlay color={color} onClose={closer}>{children}</PageOverlay>
  return <WindowOverlay color={color} {...props}>{children}</WindowOverlay>
}

function WindowOverlay({ children, color, ...props }: Omit<ModalProps, 'visible'> & { color: string }) {
  // Such a window reaches under the system's bars: what is in it has to stay between them.
  const inset = useSafeAreaInsets()
  const [scope] = useState(() => Math.random().toString(36).slice(2))
  return (
    <Modal visible statusBarTranslucent navigationBarTranslucent {...props}>
      <KeyboardScope.Provider value={scope}>
        <KeyboardInset.Provider value={inset.bottom}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <View style={{ flex: 1, backgroundColor: color, paddingTop: inset.top, paddingBottom: inset.bottom }} onTouchStart={touched}>
              {children}
            </View>
            <SecureKeyboardHost />
          </KeyboardAvoidingView>
        </KeyboardInset.Provider>
      </KeyboardScope.Provider>
    </Modal>
  )
}

export function Sheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  // The window reaches under the system's bars: the keyboard in it leaves room for them.
  const inset = useSafeAreaInsets()
  const [scope] = useState(() => Math.random().toString(36).slice(2))
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardScope.Provider value={scope}>
      <KeyboardInset.Provider value={inset.bottom}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Pressable style={s.veil} onPress={onClose} onTouchStart={touched}>
        <Pressable style={s.sheet} onPress={() => undefined}>
          {title ? <Text style={s.title}>{title}</Text> : null}
          <ScrollView keyboardShouldPersistTaps="handled">
            {/* Lines that come and go (a rule not met, an error) change the height of the sheet: it glides. */}
            <SmoothHeight innerStyle={{ gap: 10 }}>{children}</SmoothHeight>
          </ScrollView>
        </Pressable>
      </Pressable>
      <SecureKeyboardHost />
      </KeyboardAvoidingView>
      </KeyboardInset.Provider>
      </KeyboardScope.Provider>
    </Modal>
  )
}

// ---------- one question and one line of news, from anywhere ----------
interface Ask {
  title: string
  body?: string
  yes: string
  danger?: boolean
  /** The word that has to be typed before "yes" works. */
  type?: string
  done: (yes: boolean) => void
}
const useAsk = create<{ ask: Ask | null; toast: string | null }>(() => ({ ask: null, toast: null }))

export const confirm = (q: Omit<Ask, 'done' | 'yes'> & { yes?: string }): Promise<boolean> =>
  new Promise((done) => useAsk.setState({ ask: { yes: a().confirm, ...q, done } }))

let timer: ReturnType<typeof setTimeout> | undefined
export const toast = (text: string): void => {
  clearTimeout(timer)
  useAsk.setState({ toast: text })
  timer = setTimeout(() => useAsk.setState({ toast: null }), 3500)
}

/** Runs an action and says what went wrong, if it did. */
export const attempt = (run: () => Promise<unknown>): void => {
  run().catch((e) => toast(errorText(e)))
}

export const dropDialogs = (): void => {
  useAsk.getState().ask?.done(false)
  useAsk.setState({ ask: null, toast: null })
}

export function Dialogs() {
  const { ask, toast: line } = useAsk()
  const [typed, setTyped] = useState('')
  const text = useA()
  const close = (yes: boolean) => {
    useAsk.setState({ ask: null })
    setTyped('')
    ask?.done(yes)
  }
  return (
    <>
      <Sheet visible={!!ask} onClose={() => close(false)} title={ask?.title}>
        {ask?.body ? <Text style={s.hint}>{ask.body}</Text> : null}
        {ask?.type ? <Field label={text.typeToConfirm(ask.type)} value={typed} onChangeText={setTyped} /> : null}
        {ask ? <Button title={ask.yes} kind={ask.danger ? 'danger' : undefined} disabled={!!ask.type && typed !== ask.type} onPress={() => close(true)} /> : null}
        <Button title={text.cancel} kind="plain" onPress={() => close(false)} />
      </Sheet>
      {line ? (
        <View style={s.toast} pointerEvents="none">
          <Text style={{ color: '#fff', fontSize: 15 }}>{line}</Text>
        </View>
      ) : null}
    </>
  )
}

/** A message that has no text to show (deleted, destroyed, not verified): a card in the middle that no message could imitate. */
export function SystemCard({ icon, title, detail, warn, plain }: { icon: IconName; title: string; detail: string; warn?: boolean; plain?: boolean }) {
  // As on the web page: a deleted message is quiet grey, one that cannot be trusted or read stands out.
  const color = plain ? C.dim : warn ? '#c77700' : '#ff3b30'
  const look = plain
    ? { borderColor: C.line, borderStyle: 'solid' as const, backgroundColor: 'transparent' }
    : { borderColor: warn ? '#ff9500' : color, backgroundColor: warn ? 'rgba(255,149,0,0.08)' : 'rgba(255,59,48,0.07)' }
  return (
    <View style={[styles.card, look]}>
      <Icon name={icon} size={16} color={color} />
      <Text style={{ color, fontSize: 13, fontWeight: '700' }}>{title}</Text>
      <Text style={{ color, fontSize: 12, opacity: 0.75 }}>{detail}</Text>
    </View>
  )
}

/** A swipe to the right goes back. The page follows the finger; a short or slanted swipe is not one, and lists keep scrolling. */
export { SwipeBack } from './pages'

const styles = themed(() => ({
  glow: { elevation: 3, shadowColor: '#f0b428' },
  card: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', gap: 8, marginVertical: 6, paddingVertical: 6, paddingHorizontal: 14, maxWidth: '92%', borderWidth: 1, borderStyle: 'dashed', borderRadius: 10 },
}))
