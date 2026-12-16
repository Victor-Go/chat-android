/** Setting the two codes after a password sign-in, and entering one of them later. */
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native'
import { useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { codeProblem, pairProblem } from '../app/codes'
import { canRetry, DAYS, enroll, forget, prepare, registration, unlock, type Days, type Registration, type UnlockResult } from '../app/device'
import { lockNow, signedIn, uncover, useApp } from '../app/lock'
import { useWords, words } from '../app/words'
import { dateTime } from '../app/dates'
import { Addresses } from './Addresses'
import { Icon } from './icons'
import { a as appText, Button, C, confirm, errorText, Field, s } from './kit'

const digits = (t: string) => t.replace(/\D/g, '').slice(0, 6)
const Code = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <Field label={label} value={value} onChangeText={(t) => onChange(digits(t))} keyboardType="number-pad" secureTextEntry maxLength={6} />
)

export function Setup() {
  const w = useWords()
  const { a } = useLang()
  const [code, setCode] = useState('')
  const [again, setAgain] = useState('')
  const [duress, setDuress] = useState('')
  const [duressAgain, setDuressAgain] = useState('')
  const [days, setDays] = useState<Days>(1)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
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
    setBusy(true)
    try {
      await enroll(code, duress || null, days)
      signedIn('main')
    } catch (e) {
      // Asking for a proof means the password was typed more than ten minutes ago.
      const late = (e as { code?: string }).code === 'pow_invalid'
      setError(late ? w.setupLate : errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.body, { paddingTop: 30 }]} keyboardShouldPersistTaps="handled">
      <Text style={[s.title, { fontSize: 24 }]}>{w.setupTitle}</Text>
      <Text style={s.hint}>{w.setupHint}</Text>
      <Code label={w.code} value={code} onChange={setCode} />
      <Code label={w.codeAgain} value={again} onChange={setAgain} />
      <Code label={w.duress} value={duress} onChange={setDuress} />
      <Text style={s.hint}>{w.duressHint}</Text>
      {duress ? <Code label={w.duressAgain} value={duressAgain} onChange={setDuressAgain} /> : null}
      <Text style={s.section}>{w.daysLabel}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {DAYS.map((d) => (
          <Button key={d} title={w.days(d)} kind={days === d ? undefined : 'plain'} style={s.segment} onPress={() => setDays(d)} />
        ))}
      </View>
      <Text style={s.hint}>{w.daysHint}</Text>
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title={w.save} onPress={() => void save()} busy={busy} />
      <Button title={a.logout} kind="plain" onPress={() => void lockNow()} />
    </ScrollView>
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
      {over || busy ? null : <Addresses />}
    </View>
  )
}
