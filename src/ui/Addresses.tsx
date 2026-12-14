/** A small place on the sign-in and unlock screens for the address line an administrator sends when the server has moved. */
import { useState } from 'react'
import { Text, View } from 'react-native'
import { takeAddresses } from '../app/server'
import { useWords } from '../app/words'
import { Shell } from '../native'
import { Button, C, Field, s } from './kit'

export function Addresses() {
  const w = useWords()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<'ok' | 'invalid' | 'old' | null>(null)
  if (!open) return <Button title={w.addressOpen} kind="plain" onPress={() => setOpen(true)} />
  const use = async () => {
    setBusy(true)
    const result = await takeAddresses(text).catch(() => 'invalid' as const)
    setBusy(false)
    setAnswer(result)
    if (result === 'ok') setText('')
  }
  return (
    <View style={{ gap: 8, alignSelf: 'stretch' }}>
      <Field label={w.addressLabel} value={text} multiline maxLength={20000} style={{ maxHeight: 90 }} onChangeText={(t) => { setText(t); setAnswer(null) }} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title={w.addressPaste} kind="plain" style={s.segment} onPress={() => void Shell.paste().then((t) => { setText(t.slice(0, 20000)); setAnswer(null) })} />
        <Button title={w.addressUse} style={s.segment} busy={busy} disabled={!text.trim()} onPress={() => void use()} />
      </View>
      {answer ? <Text style={[s.hint, { color: answer === 'ok' ? C.ok : C.danger }]}>{answer === 'ok' ? w.addressOk : answer === 'old' ? w.addressOld : w.addressInvalid}</Text> : null}
    </View>
  )
}
