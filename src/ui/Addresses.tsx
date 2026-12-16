/** A small place on the sign-in and unlock screens for the address line an administrator sends when the server has moved. */
import { useState } from 'react'
import { Text, View } from 'react-native'
import { takeAddresses } from '../app/server'
import { useWords } from '../app/words'
import { Shell } from '../native'
import { Button, C, s } from './kit'

export function Addresses() {
  const w = useWords()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<'ok' | 'invalid' | 'old' | null>(null)
  if (!open) return <Button title={w.addressOpen} kind="plain" onPress={() => setOpen(true)} />
  // Pasted and used in one step: there is no field, so no keyboard comes up over it.
  const use = async () => {
    setBusy(true)
    setAnswer(null)
    const text = await Shell.paste().catch(() => '')
    setAnswer(await takeAddresses(text.slice(0, 20000)).catch(() => 'invalid' as const))
    setBusy(false)
  }
  return (
    <View style={{ gap: 8, alignSelf: 'stretch' }}>
      <Button title={w.addressPaste} busy={busy} onPress={() => void use()} />
      {answer ? <Text style={[s.hint, { color: answer === 'ok' ? C.ok : C.danger }]}>{answer === 'ok' ? w.addressOk : answer === 'old' ? w.addressOld : w.addressInvalid}</Text> : null}
    </View>
  )
}
