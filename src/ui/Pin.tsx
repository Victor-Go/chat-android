/** Setting the two codes after a password sign-in, and entering one of them later. */
import { proveForDevice } from '../../chat-front/src/chat/client'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native'
import { useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { codeProblem, pairProblem } from '../app/codes'
import { canRetry, DAYS, enroll, forget, prepare, registration, unlock, type Days, type Registration, type UnlockResult } from '../app/device'
import { lockNow, signedIn, uncover, useApp } from '../app/lock'
import { useWords, words } from '../app/words'
import { dateTime } from '../app/dates'
import { Foot } from './Foot'
import { Icon } from './icons'
import { a as appText, Button, C, confirm, errorText, Field, s } from './kit'
import { SecureKeyboardHost } from './SecureKeyboard'

type Slot = 'code' | 'again' | 'duress' | 'duressAgain'

/** A six-digit field. It is no text field: the digits come from the keypad under the page, so the phone's keyboard never opens. */
function Code({ label, value, active, onPress, onTop }: { label: string; value: string; active: boolean; onPress: () => void; onTop: (y: number) => void }) {
  return (
    <View onLayout={(e) => onTop(e.nativeEvent.layout.y)}>
      <Text style={s.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[s.input, { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }, active && { borderColor: C.accent }]}>
        {Array.from(value, (_, i) => (
          <View key={i} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.text }} />
        ))}
      </Pressable>
    </View>
  )
}

/** The keys of the unlock screen, smaller, in a panel of its own under the page: the page gets shorter and nothing is covered. */
function CodePad({ onKey, onClose }: { onKey: (key: string) => void; onClose: () => void }) {
  const size = 58
  return (
    <View style={{ paddingTop: 10, paddingBottom: 10, borderTopWidth: 1, borderColor: C.line, backgroundColor: C.bg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignSelf: 'center', width: 3 * (size + 28) }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'close', '0', '⌫'].map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={key === 'close' ? appText().close : key}
            onPress={() => (key === 'close' ? onClose() : onKey(key))}
            style={({ pressed }) => ({ width: size, height: size, marginVertical: 4, marginHorizontal: 14, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: key === 'close' ? 'transparent' : pressed ? C.line : C.card })}
          >
            {key === '⌫' ? <Icon name="delete" size={24} color={C.text} /> : key === 'close' ? <Icon name="chevronDown" size={26} color={C.dim} /> : <Text style={{ fontSize: 24, color: C.text }}>{key}</Text>}
          </Pressable>
        ))}
      </View>
    </View>
  )
}

/**
 * The two codes. After a password sign-in this is the whole screen. With `onDone` it is a page of the settings (which has its own header and
 * keyboard) for setting them again: the server checks the account password first, always, and the fields come after that and are saved with
 * the proof it gave. No term is chosen there. Nothing on the page depends on whether there is a duress code now.
 */
export function Setup({ onDone }: { onDone?: () => void }) {
  const w = useWords()
  const { m, a } = useLang()
  const [code, setCode] = useState('')
  const [again, setAgain] = useState('')
  const [duress, setDuress] = useState('')
  const [duressAgain, setDuressAgain] = useState('')
  const [days, setDays] = useState<Days>(7)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState<Slot | null>('code')
  // Not null: the password is asked for (first thing when setting the codes again; else when the sign-in's ticket has run out). What was
  // typed on this page stays.
  const [password, setPassword] = useState<string | null>(onDone ? '' : null)
  const [proof, setProof] = useState<string | null>(null)
  const scroll = useRef<ScrollViewInstance>(null)
  const tops = useRef<Partial<Record<Slot, number>>>({})
  const show = (slot: Slot | null) => {
    if (slot) scroll.current?.scrollTo({ y: Math.max(0, (tops.current[slot] ?? 0) - 12), animated: true })
  }
  useEffect(() => show(active), [active])
  const values: Record<Slot, [string, (v: string) => void]> = { code: [code, setCode], again: [again, setAgain], duress: [duress, setDuress], duressAgain: [duressAgain, setDuressAgain] }
  const press = (key: string) => {
    if (!active || busy) return
    const [value, set] = values[active]
    if (key === '⌫') return set(value.slice(0, -1))
    if (value.length >= 6) return
    set(value + key)
    // A full field hands over to the next one; after the last the keypad goes.
    if (value.length === 5) setActive(active === 'code' ? 'again' : active === 'again' ? 'duress' : active === 'duress' ? 'duressAgain' : null)
  }
  const field = (slot: Slot, label: string) => (
    <Code label={label} value={values[slot][0]} active={active === slot} onPress={() => setActive(slot)} onTop={(y) => (tops.current[slot] = y)} />
  )

  const check = async () => {
    if (busy || !password) return
    setBusy(true)
    setError(null)
    try {
      setProof(await proveForDevice(password))
      setPassword(null)
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'unauthorized' ? a.wrongPassword : errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (busy) return
    const problem = codeProblem(code)
    if (problem) return setError(problem === 'format' ? w.codeFormat : w.codeEasy)
    if (code !== again) return setError(w.codeMismatch)
    if (duress) {
      const own = codeProblem(duress)
      if (own) return setError(own === 'format' ? w.codeFormat : w.codeEasy)
      if (duress !== duressAgain) return setError(w.codeMismatch)
      const pair = pairProblem(code, duress)
      if (pair) return setError(pair === 'alike' ? w.pairAlike : pair === 'reversed' ? w.pairReversed : w.pairNext)
    }
    setError(null)
    setActive(null)
    setBusy(true)
    try {
      await enroll(code, duress || null, days, proof !== null ? { proof } : password !== null ? { password } : undefined)
      if (onDone) onDone()
      else signedIn('main')
    } catch (e) {
      const refused = (e as { code?: string }).code === 'pow_invalid'
      if (onDone && refused) {
        // Two minutes have passed, or a try that got no answer has spent the proof.
        setProof(null)
        setPassword('')
        setError(a.code.proofExpired)
      } else if (password === null && refused) {
        // The ticket of the sign-in lasts ten minutes. After that it is the password, without a word about it.
        setPassword('')
      } else setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (password !== null) {
    const go = () => {
      if (password && !busy) void (onDone ? check() : save())
    }
    return (
      <View style={s.screen}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.body, { paddingTop: 30 }]} keyboardShouldPersistTaps="handled">
          <Text style={[s.title, { fontSize: 24 }]}>{w.setupPassword}</Text>
          <Field keyboard label={m.password} value={password} onChangeText={setPassword} onSubmitEditing={go} secureTextEntry editable={!busy} />
          {error ? <Text style={s.error}>{error}</Text> : null}
          <Button title={w.setupContinue} onPress={go} busy={busy} disabled={!password} />
          {onDone ? null : <Button title={a.logout} kind="plain" onPress={() => void lockNow()} />}
        </ScrollView>
        {onDone ? null : <SecureKeyboardHost />}
      </View>
    )
  }

  return (
    <View style={s.screen}>
    <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={[s.body, { paddingTop: 30 }]} keyboardShouldPersistTaps="handled" onLayout={() => show(active)}>
      {onDone ? null : <Text style={[s.title, { fontSize: 24 }]}>{w.setupTitle}</Text>}
      <Text style={s.hint}>{w.setupHint}</Text>
      {field('code', w.code)}
      {field('again', w.codeAgain)}
      {field('duress', w.duress)}
      {onDone ? <Text style={s.hint}>{a.code.form.duressClears}</Text> : null}
      <Text style={s.hint}>{w.duressHint}</Text>
      {duress ? field('duressAgain', w.duressAgain) : null}
      {/* The term is chosen once, after the password sign-in: setting the codes again does not renew it. */}
      {onDone ? null : <>
      <Text style={s.section}>{w.daysLabel}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {DAYS.map((d) => (
          <Button key={d} title={w.days(d)} kind={days === d ? undefined : 'plain'} style={s.segment} onPress={() => setDays(d)} />
        ))}
      </View>
      <Text style={s.hint}>{w.daysHint}</Text>
      </>}
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title={w.save} onPress={() => void save()} busy={busy} />
      {onDone ? null : <Button title={a.logout} kind="plain" onPress={() => void lockNow()} />}
    </ScrollView>
    {active ? <CodePad onKey={press} onClose={() => setActive(null)} /> : null}
    </View>
  )
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']

/** The keypad. With `over` it lies over a call and only lifts the cover. */
export function Unlock({ over, onCancel }: { over?: boolean; onCancel?: () => void }) {
  const w = useWords()
  const { a } = useLang()
  const notice = useApp((st) => st.notice)
  const [reg, setReg] = useState<Registration | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(false)
  const skew = useChat((st) => st.clockSkew)
  // The keys are circles; smaller ones on a short screen, so that the whole page still fits.
  const size = useWindowDimensions().height < 700 ? 64 : 72

  useEffect(() => {
    void registration().then((r) => {
      setReg(r)
      if (!r) {
        if (!over) useApp.setState({ screen: 'password' })
      } else prepare(r.deviceId)
    })
  }, [over])

  const show = (result: UnlockResult) => {
    setRetry(result.kind === 'retry' && canRetry())
    if (result.kind === 'ok') return over ? uncover() : signedIn('main', true)
    if (result.kind === 'wrong') return setError(words().wrong(result.attemptsLeft))
    if (result.kind === 'retry') return setError(words()[result.code])
    // The registration is over, or cannot be used: on to the password.
    const note = () => (result.kind === 'password' ? words().keyUnusable : result.reason === 'attempts' ? words().attempts : result.reason === 'expired' ? words().expired : appText().lockedKicked)
    void lockNow().then(() => useApp.setState({ screen: 'password', notice: note }))
  }

  const run = async (value: string | null) => {
    setBusy(true)
    setError(null)
    try {
      show(await unlock(value))
    } finally {
      setBusy(false)
      setCode('')
    }
  }

  const press = (key: string) => {
    if (busy || !key) return
    if (key === '⌫') return setCode(code.slice(0, -1))
    const next = (code + key).slice(0, 6)
    setCode(next)
    if (next.length === 6) void run(next)
  }

  const usePassword = async () => {
    if (!(await confirm({ title: w.usePassword, body: w.usePasswordConfirm, danger: true }))) return
    await forget()
    await lockNow()
    useApp.setState({ screen: 'password', notice: null })
  }

  return (
    <View style={[s.screen, { justifyContent: 'center', padding: 24, gap: 14 }]}>
      <Text style={[s.title, { textAlign: 'center', fontSize: 22 }]}>{over ? w.unlockToView : w.unlockTitle}</Text>
      {notice && !over ? <Text style={[s.error, { textAlign: 'center' }]}>{notice()}</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14, minHeight: 24, alignItems: 'center' }}>
        {busy ? <ActivityIndicator color={C.accent} /> : [0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: C.text, backgroundColor: i < code.length ? C.text : 'transparent' }} />
        ))}
      </View>
      <Text style={[s.error, { textAlign: 'center', minHeight: 20 }]}>{busy ? w.unlockWorking : (error ?? '')}</Text>
      {retry ? <Button title={w.retry} onPress={() => void run(null)} busy={busy} /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignSelf: 'center', width: 3 * (size + 16) }}>
        {KEYS.map((key, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={key}
            onPress={() => press(key)}
            style={({ pressed }) => ({ width: size, height: size, margin: 8, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: key ? (pressed ? C.line : C.card) : 'transparent' })}
          >
            {key === '⌫' ? <Icon name="delete" size={28} color={C.text} /> : <Text style={{ fontSize: 26, color: C.text }}>{key}</Text>}
          </Pressable>
        ))}
      </View>
      {reg && !over ? <Text style={[s.hint, { textAlign: 'center' }]}>{w.termUntil(dateTime(reg.expiresAt - skew))}</Text> : null}
      {over && onCancel ? <Button title={a.back} kind="plain" onPress={onCancel} /> : <Button title={w.usePassword} kind="plain" onPress={() => void usePassword()} />}
      {over || busy ? null : (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
          <Foot />
        </View>
      )}
    </View>
  )
}
