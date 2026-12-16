/**
 * The two round buttons at the foot of the sign-in and unlock screens: the app's update on the left, the server address string on the
 * right. Each opens a page. They work before anybody is signed in, since an app that is too old or has lost its server cannot sign in.
 */
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { takeAddresses } from '../app/server'
import { checkNow, startUpdates, useUpdate } from '../app/update'
import { useWords } from '../app/words'
import { Shell } from '../native'
import { Icon, type IconName } from './icons'
import { Button, C, Header, s } from './kit'
import { PageOverlay } from './pages'
import { installUpdate, offerUpdate, touchUpdate } from './updates'

function Round({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? C.line : C.card })}
    >
      <Icon name={icon} size={24} color={C.accent} />
    </Pressable>
  )
}

export function Foot() {
  const w = useWords()
  const [page, setPage] = useState<'update' | 'address' | null>(null)
  const close = useCallback(() => setPage(null), [])
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16, alignSelf: 'stretch' }}>
      <Round icon="refreshCw" label={w.updateTitle} onPress={() => setPage('update')} />
      <Round icon="link" label={w.addressTitle} onPress={() => setPage('address')} />
      {page === 'update' ? (
        <PageOverlay color={C.bg} onClose={close}>
          <UpdatePage back={close} />
        </PageOverlay>
      ) : page === 'address' ? (
        <PageOverlay color={C.bg} onClose={close}>
          <AddressPage back={close} />
        </PageOverlay>
      ) : null}
    </View>
  )
}

function UpdatePage({ back }: { back: () => void }) {
  const w = useWords()
  const update = useUpdate()
  const [answer, setAnswer] = useState<'checking' | 'latest' | 'found' | 'unreachable'>('checking')
  const check = useCallback(() => {
    setAnswer('checking')
    void checkNow().then(setAnswer)
  }, [])
  useEffect(() => {
    // Listens for the download's progress and end; the periodic check belongs to the signed-in app.
    const stop = startUpdates(() => false, () => undefined)
    check()
    return stop
  }, [check])
  // As after signing in: a finished download is offered at once.
  const ready = update.phase === 'ready' ? update.version : null
  useEffect(() => {
    if (ready) void offerUpdate(ready)
  }, [ready])
  const percent = update.total > 0 ? Math.min(100, Math.floor((update.done / update.total) * 100)) : 0
  const centre = { textAlign: 'center' as const }
  return (
    <View style={s.screen}>
      <Header title={w.updateTitle} back={back} />
      <View style={{ padding: 24, gap: 14 }}>
        <Text style={[s.hint, centre]}>{w.updateCurrent(Shell.version())}</Text>
        {update.phase !== 'none' ? (
          <>
            <Text style={[s.title, centre]}>{w.updateFound(update.version)}</Text>
            {update.phase === 'downloading' ? (
              <>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line, overflow: 'hidden' }}>
                  <View style={{ height: 6, width: `${percent}%`, backgroundColor: C.accent }} />
                </View>
                <Text style={[s.hint, centre]}>{w.updateProgress(percent)}</Text>
                <Button title={w.updateCancel} kind="plain" onPress={() => void touchUpdate('downloading', update.version)} />
              </>
            ) : update.phase === 'ready' ? (
              <>
                <Text style={[s.hint, centre]}>{w.updateDownloaded}</Text>
                <Button title={w.updateInstall} onPress={() => void installUpdate()} />
              </>
            ) : (
              <Button title={w.updateDownload} onPress={() => void touchUpdate('available', update.version)} />
            )}
          </>
        ) : answer === 'checking' || answer === 'found' ? (
          <Text style={[s.hint, centre]}>{w.updateChecking}</Text>
        ) : (
          <>
            <Text style={[answer === 'latest' ? s.hint : s.error, centre]}>{answer === 'latest' ? w.updateLatest : w.updateUnreachable}</Text>
            <Button title={w.retry} kind="plain" onPress={check} />
          </>
        )}
      </View>
    </View>
  )
}

/** The line an administrator sends when the server has moved. It is pasted: there is no text field. */
function AddressPage({ back }: { back: () => void }) {
  const w = useWords()
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<'ok' | 'invalid' | 'old' | null>(null)
  const use = async () => {
    setBusy(true)
    setAnswer(null)
    const text = await Shell.paste().catch(() => '')
    setAnswer(await takeAddresses(text.slice(0, 20000)).catch(() => 'invalid' as const))
    setBusy(false)
  }
  return (
    <View style={s.screen}>
      <Header title={w.addressTitle} back={back} />
      <View style={{ padding: 24, gap: 14 }}>
        <Button title={w.addressPaste} busy={busy} onPress={() => void use()} />
        {answer ? <Text style={[s.hint, { textAlign: 'center', color: answer === 'ok' ? C.ok : C.danger }]}>{answer === 'ok' ? w.addressOk : answer === 'old' ? w.addressOld : w.addressInvalid}</Text> : null}
      </View>
    </View>
  )
}
