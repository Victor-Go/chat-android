/** The web page's sign-in and sign-up, with the same checks and texts. */
import { useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Cancelled, cancelWorkNow, login, register, type Progress } from '../../chat-front/src/chat/client'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { useChat } from '../../chat-front/src/chat/store'
import { useHealth, useLang } from '../../chat-front/src/chat/useChat'
import { badPasswordChars, checkHandle, checkPassword, HANDLE_MAX, INVITE_MAX, normalizePassword, PASSWORD_MAX, sanitizeHandleInput, sanitizeInvite } from '../../chat-front/src/chat/validation'
import { forget } from '../app/device'
import { signedIn, useApp } from '../app/lock'
import { lookAgain, server } from '../app/server'
import { useWords } from '../app/words'
import { Foot } from './Foot'
import { Button, C, errorText, Field, s } from './kit'
import { SecureKeyboardHost, useKeyboard } from './SecureKeyboard'
import { SmoothHeight } from './SmoothHeight'

export function SignIn() {
  const { m, a, toggle } = useLang()
  const w = useWords()
  const notice = useApp((st) => st.notice)
  const [tab, setTab] = useState<'in' | 'up'>('in')
  const [handle, setHandle] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [invite, setInvite] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [busy, setBusy] = useState(false)
  // They would sit on top of the keyboard and take the form's room.
  const typing = useKeyboard((st) => !!st.target)
  const { state, connectivity, recheck } = useHealth()
  const inviteRequired = (state.kind === 'ok' || state.kind === 'slow') && state.health.features.inviteRequired
  const unreachable = connectivity.kind === 'allDown' || connectivity.kind === 'httpDown' || connectivity.kind === 'wsDown'
  useEffect(() => {
    if (unreachable) lookAgain()
  }, [unreachable])

  const problem = tab === 'up' && handle ? checkHandle(handle) : null
  const failing = new Set(checkPassword(password))

  const submit = async () => {
    setError(null)
    if (tab === 'up') {
      if (checkHandle(handle) || failing.size > 0) return setError(m.fixErrors)
      if (normalizePassword(password) !== normalizePassword(repeat)) return setError(m.mismatch)
      if (inviteRequired && !invite.trim()) return setError(m.inviteRequired)
    }
    if (!handle || !password) return
    setBusy(true)
    try {
      if (tab === 'in') await login(handle, password, setProgress)
      else await register(handle, password, invite.trim() || undefined, setProgress)
      setPassword('')
      setRepeat('')
      // The server has ended this phone's earlier registration: what it kept is of no use now.
      await forget()
      signedIn('setup', false)
    } catch (e) {
      if (!(e instanceof Cancelled)) setError(errorText(e instanceof ApiError ? e : new ApiError(0, 'internal')))
    } finally {
      setBusy(false)
      setProgress(null)
      useChat.setState({ notice: null })
    }
  }

  const step = progress
    ? { derive: m.stepDerive, pow: m.stepPow, server: m.stepServer, submit: m.stepSubmit, create: m.stepCreate, vault: m.stepVault }[progress.step]
    : null
  const link =
    connectivity.kind === 'ok'
      ? { text: m.status.ok(connectivity.rttMs), color: C.ok }
      : connectivity.kind === 'slow'
        ? { text: m.status.slow(connectivity.rttMs), color: C.owner }
        : connectivity.kind === 'checking'
          ? { text: m.status.checking, color: C.dim }
          : {
              text:
                !server.api || connectivity.kind === 'unconfigured' ? w.noServer
                : connectivity.kind === 'httpDown' ? m.status.httpDown
                : connectivity.kind === 'wsDown' ? m.status.wsDown
                : connectivity.kind === 'incompatible' ? w.protocol_unsupported
                : m.status.allDown,
              color: C.danger,
            }

  return (
    <View style={s.screen}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.body, { paddingTop: 30 }]} keyboardShouldPersistTaps="handled">
      {/* What comes and goes on this page (rules, hints, messages) changes its height: it glides. */}
      <SmoothHeight innerStyle={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[s.title, { fontSize: 28 }]}>{m.appTitle}</Text>
        <Button title={m.langSwitch} kind="plain" onPress={() => { toggle(); setError(null) }} />
      </View>
      {notice ? <Text style={s.error}>{notice()}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, color: link.color, fontSize: 13 }}>● {link.text}</Text>
        <Button title={m.status.retry} kind="plain" disabled={connectivity.kind === 'checking'} onPress={recheck} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['in', 'up'] as const).map((t) => (
          <Button key={t} title={t === 'in' ? m.signIn : m.signUp} kind={tab === t ? undefined : 'plain'} style={s.segment} onPress={() => { setTab(t); setError(null) }} />
        ))}
      </View>
      <Field keyboard accepts={(c) => sanitizeHandleInput(c) === c} label={m.handle} value={handle} maxLength={HANDLE_MAX} onChangeText={(t) => setHandle(sanitizeHandleInput(t))} editable={!busy} />
      {tab === 'up' ? <Text style={[s.hint, problem && { color: C.danger }]}>{problem && problem !== 'empty' ? m.handleProblem[problem] : m.handleHint}</Text> : null}
      <Field keyboard label={m.password} value={password} maxLength={PASSWORD_MAX} onChangeText={setPassword} onSubmitEditing={tab === 'in' ? () => void submit() : undefined} secureTextEntry={!shown} editable={!busy} />
      <Button title={shown ? m.hide : m.show} kind="plain" onPress={() => setShown(!shown)} />
      {tab === 'up' ? (
        <>
          <View>
            {(Object.keys(m.rule) as (keyof typeof m.rule)[]).map((k) => (
              <Text key={k} style={[s.hint, !failing.has(k) && { color: C.ok }]}>{failing.has(k) ? '○' : '✓'} {m.rule[k]}</Text>
            ))}
          </View>
          {failing.has('chars') ? <Text style={[s.hint, { color: C.danger }]}>{m.badChars(badPasswordChars(password).join(' '))}</Text> : null}
          <Field keyboard label={m.passwordRepeat} value={repeat} onChangeText={setRepeat} secureTextEntry={!shown} editable={!busy} />
          <Field keyboard accepts={(c) => sanitizeInvite(c) === c} label={m.inviteCode} value={invite} maxLength={INVITE_MAX} onChangeText={(t) => setInvite(sanitizeInvite(t))} editable={!busy} />
          <Text style={s.hint}>{m.inviteHint}</Text>
          <Text style={[s.hint, { color: C.danger }]}>{m.noRecovery}</Text>
        </>
      ) : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title={tab === 'in' ? m.submitSignIn : m.submitSignUp} onPress={() => void submit()} busy={busy} disabled={!server.api} />
      {step ? (
        <>
          <Text style={s.hint}>
            {progress?.n ? m.stepOf(progress.n, progress.of ?? progress.n) : ''}
            {step}
            {progress?.fraction !== undefined ? ` ${Math.round(progress.fraction * 100)}%` : ''}
          </Text>
          {progress?.multiplier && progress.multiplier > 1 ? <Text style={s.hint}>{m.multiplierNote(progress.multiplier)}</Text> : null}
          <Button title={m.cancel} kind="plain" onPress={cancelWorkNow} />
        </>
      ) : null}
      </SmoothHeight>
    </ScrollView>
    {/* At the foot of the screen, out of the way of the form. */}
    {busy || typing ? null : <Foot />}
    <SecureKeyboardHost />
    </View>
  )
}
