/** The few building blocks every screen uses. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ModalProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SvgXml } from 'react-native-svg'
import { create } from 'zustand'
import { Icon, type IconName } from './icons'
import { touched } from '../app/lock'
import { avatarUri } from '../../chat-front/src/chat/avatar'
import { appMessages } from '../../chat-front/src/chat/i18nApp'
import { useLangStore } from '../../chat-front/src/chat/lang'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { badgeOf, useChat } from '../../chat-front/src/chat/store'

export const C = {
  bg: '#f2f2f7',
  card: '#ffffff',
  text: '#111114',
  dim: '#6e6e73',
  line: '#d9d9de',
  accent: '#0a7aff',
  danger: '#d70015',
  ok: '#1d8a4e',
  mine: '#cfe6ff',
  theirs: '#ffffff',
  admin: '#1d6fe0',
  owner: '#b8860b',
  tag: '#2e7d4f',
}

export const useA = () => appMessages[useLangStore((s) => s.lang)]
export const a = () => appMessages[useLangStore.getState().lang]

/** The web page's text for a failed request. */
export const errorText = (e: unknown): string => {
  const errors = a().errors as Record<string, string>
  return errors[e instanceof ApiError ? e.code : 'internal'] ?? errors.internal
}

export const s = StyleSheet.create({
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
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600', textAlign: 'center', includeFontPadding: false },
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
})

export function Button({ title, onPress, kind, disabled, busy, style }: { title: string; onPress: () => void; kind?: 'plain' | 'danger'; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [s.button, kind === 'plain' && s.buttonPlain, kind === 'danger' && s.buttonDanger, (disabled || busy || pressed) && { opacity: 0.5 }, style]}
    >
      {busy ? <ActivityIndicator color={kind === 'plain' ? C.accent : '#fff'} /> : <Text style={[s.buttonText, kind === 'plain' && { color: C.accent }]}>{title}</Text>}
    </Pressable>
  )
}

/** A text field. Nothing typed here is offered to autofill, the keyboard's memory or a password manager. */
export function Field({ label, style, onChangeText, ...props }: TextInputProps & { label?: string }) {
  return (
    <View>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        spellCheck={false}
        placeholderTextColor={C.dim}
        {...props}
        // Typing is use: the on-screen keyboard's touches never reach the app's views.
        onChangeText={(t) => {
          touched()
          onChangeText?.(t)
        }}
        style={[s.input, style]}
      />
    </View>
  )
}

export function Header({ title, back, backIcon = 'chevronLeft', children }: { title: ReactNode; back?: () => void; backIcon?: IconName; children?: ReactNode }) {
  return (
    <View style={s.header}>
      {back ? <HeaderButton title={a().back} icon={backIcon} onPress={back} /> : null}
      <View style={s.headerTitle}>{typeof title === 'string' ? <Name text={title} style={s.title} /> : title}</View>
      {children}
    </View>
  )
}

/** A button of a header: words, or one of the web page's icons (the words then name it for a screen reader). */
export const HeaderButton = ({ title, onPress, icon }: { title: string; onPress: () => void; icon?: IconName }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={s.headerButton}>
    {icon ? <Icon name={icon} size={24} color={C.accent} /> : <Text style={s.headerButtonText}>{title}</Text>}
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

export function Avatar({ userId, size = 40, role }: { userId: string; size?: number; role?: string }) {
  const owner = useChat((st) => badgeOf(st.admins, userId, role) === 'owner')
  const uri = avatarUri(userId)
  const xml = decodeURIComponent(uri.slice(uri.indexOf(',') + 1))
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }, owner && { borderWidth: 2, borderColor: C.owner }]}>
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
export function Overlay({ children, color = C.card, ...props }: Omit<ModalProps, 'visible'> & { color?: string }) {
  // Such a window reaches under the system's bars: what is in it has to stay between them.
  const inset = useSafeAreaInsets()
  return (
    <Modal visible statusBarTranslucent navigationBarTranslucent {...props}>
      <View style={{ flex: 1, backgroundColor: color, paddingTop: inset.top, paddingBottom: inset.bottom }} onTouchStart={touched}>
        {children}
      </View>
    </Modal>
  )
}

export function Sheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.veil} onPress={onClose} onTouchStart={touched}>
        <Pressable style={s.sheet} onPress={() => undefined}>
          {title ? <Text style={s.title}>{title}</Text> : null}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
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
