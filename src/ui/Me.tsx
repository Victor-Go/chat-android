/** The person's own page: favourites and notes, settings, the account. */
import { useEffect, useState } from 'react'
import { Image, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native'
import {
  addNote, changeHandle, changePassword, deleteAccount, editNote, favoriteFullImageUrl, favoriteImageUrl, playFavoriteVoice, refreshUsage, removeFavorite, saveLanguage, setSoundEnabled,
} from '../../chat-front/src/chat/client'
import { formatBytes } from '../../chat-front/src/chat/format'
import { useChat, type Favorite } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { stopVoice } from '../../chat-front/src/chat/voicePlayer'
import { formatDuration } from '../../chat-front/src/chat/voice'
import { checkHandle, checkPassword, HANDLE_MAX, NOTE_MAX, sanitizeHandleInput } from '../../chat-front/src/chat/validation'
import { forget, remove } from '../app/device'
import { lockNow, quietly, useApp } from '../app/lock'
import { useWords } from '../app/words'
import { askToNotify, configureAlerts } from '../app/alerts'
import { Alerts, onNative, Shell } from '../native'
import { dateTime } from '../app/dates'
import { a as appText, attempt, Avatar, Button, C, confirm, errorText, Field, Header, Name, Overlay, Row, s, Sheet, TitleBadge, toast } from './kit'

function FavoriteRow({ f, onEdit }: { f: Favorite; onEdit: () => void }) {
  const { a } = useLang()
  const w = useWords()
  const { width, height } = useWindowDimensions()
  const [uri, setUri] = useState<string | null>(null)
  const [full, setFull] = useState<string | null>(null)
  useEffect(() => {
    if (f.kind === 'image') void favoriteImageUrl(f).then(setUri)
  }, [f.id])
  return (
    <View style={[s.group, { padding: 12, gap: 6 }]}>
      <Text style={s.hint}>{f.kind === 'note' ? a.noteTag : `@${f.from}`} · {dateTime(f.time)}</Text>
      {f.text === null ? <Text style={s.hint}>{a.undecryptable}</Text> : f.kind === 'voice' ? (
        <Pressable onPress={() => attempt(() => playFavoriteVoice(f))} onLongPress={stopVoice}>
          <Text style={s.rowText}>▶ {a.voiceShort} {formatDuration(f.ms ?? 0)}</Text>
        </Pressable>
      ) : f.kind === 'image' ? (
        <Pressable onPress={() => void favoriteFullImageUrl(f).then((u) => (u ? setFull(u) : toast(a.imageFailed)))}>
          {uri ? <Image source={{ uri }} style={{ width: 180, height: 180 }} resizeMode="cover" /> : <Text style={s.hint}>{a.loading}</Text>}
        </Pressable>
      ) : (
        <Text style={s.rowText} selectable>{f.text}</Text>
      )}
      <View style={{ flexDirection: 'row', gap: 16 }}>
        {f.kind === 'note' && f.text !== null ? <Button title={a.noteEdit} kind="plain" onPress={onEdit} /> : null}
        {f.text !== null && (!f.kind || f.kind === 'text' || f.kind === 'note') ? <Button title={w.copy} kind="plain" onPress={() => { Shell.copy(f.text as string); toast(w.copied) }} /> : null}
        <Button title={a.removeFavorite} kind="plain" onPress={async () => { if (await confirm({ title: a.unfavorite, danger: true })) attempt(() => removeFavorite(f.id)) }} />
      </View>
      {full ? <Overlay color="#000" onRequestClose={() => setFull(null)}>
        <Pressable style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center' }} onPress={() => setFull(null)}>
          <Image source={{ uri: full }} resizeMode="contain" style={{ width, height }} />
        </Pressable>
      </Overlay> : null}
    </View>
  )
}

function Favorites({ onClose }: { onClose: () => void }) {
  const { a } = useLang()
  const favorites = useChat((st) => st.favorites)
  const [editing, setEditing] = useState<{ id: string | null; text: string } | null>(null)
  return (
    <Overlay animationType="slide" onRequestClose={onClose}>
      <View style={s.screen}>
        <Header title={a.favorites} back={onClose}>
          <Button title={a.noteNew} kind="plain" onPress={() => setEditing({ id: null, text: '' })} />
        </Header>
        <ScrollView contentContainerStyle={s.body}>
          {favorites.length ? favorites.map((f) => <FavoriteRow key={f.id} f={f} onEdit={() => setEditing({ id: f.id, text: f.text ?? '' })} />) : <Text style={s.hint}>{a.noFavorites}</Text>}
          <Text style={s.hint}>{a.favoritesNote}</Text>
        </ScrollView>
        <Sheet visible={!!editing} onClose={() => setEditing(null)} title={a.noteNew}>
          <TextInput
            multiline
            value={editing?.text ?? ''}
            maxLength={NOTE_MAX}
            autoComplete="off"
            placeholder={a.notePlaceholder(NOTE_MAX)}
            onChangeText={(t) => setEditing((e) => e && { ...e, text: t })}
            style={[s.input, { minHeight: 120, textAlignVertical: 'top' }]}
          />
          <Button
            title={a.noteSave}
            disabled={!editing?.text.trim()}
            onPress={() => {
              const e = editing
              if (!e) return
              setEditing(null)
              attempt(() => (e.id ? editNote(e.id, e.text) : addNote(e.text)))
            }}
          />
        </Sheet>
      </View>
    </Overlay>
  )
}

export function Me({ pin }: { pin: boolean }) {
  const { a, m, lang } = useLang()
  const w = useWords()
  const { me, sound, usage, groups, favorites, title, socket } = useChat()
  const [page, setPage] = useState<'' | 'favorites' | 'handle' | 'password' | 'delete'>('')
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [alerts, setAlerts] = useState(true)
  const [awake, setAwake] = useState(true)
  useEffect(() => {
    const look = () => void Alerts.batteryExempt().then(setAwake)
    look()
    void Alerts.enabled().then(setAlerts)
    // Back from the system's question about the battery.
    return onNative('chatBack', look)
  }, [])
  useEffect(() => {
    void refreshUsage().catch(() => {})
  }, [])
  if (!me) return null
  const show = (p: typeof page) => {
    setFirst('')
    setSecond('')
    setNote(null)
    setPage(p)
  }
  const run = async (work: () => Promise<unknown>, done: () => void) => {
    setBusy(true)
    setNote(null)
    try {
      await work()
      done()
    } catch (e) {
      setNote(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const signOut = async () => {
    if (!(await confirm({ title: w.removePhone, body: w.removePhoneConfirm, danger: true, yes: a.logout }))) return
    await remove()
    await lockNow()
    useApp.setState({ screen: 'password', notice: null })
  }

  return (
    <View style={s.screen}>
      <Header title={a.tabMe} />
      <ScrollView contentContainerStyle={s.body}>
        <View style={[s.group, { alignItems: 'center', padding: 16, gap: 6 }]}>
          <Avatar userId={me.userId} size={76} role={me.role} />
          <Name text={`@${me.handle}${me.alias ? ` (${me.alias})` : ''}`} center />
          <TitleBadge userId={me.userId} role={me.role} />
          {pin && title ? <Text style={s.hint}>{w.adminNeedsPassword}</Text> : null}
        </View>
        {usage ? (
          <View style={[s.group, { padding: 12 }]}>
            <Text style={s.hint}>{a.usageTitle}: {a.usageValue(usage.used, usage.limit)}</Text>
            <Text style={s.hint}>{a.usageFilesTitle}: {a.usageFilesValue(formatBytes(usage.fileBytes ?? 0), usage.fileLimit == null ? null : Math.round(usage.fileLimit / 1_000_000))}</Text>
          </View>
        ) : null}
        <View style={s.group}>
          <Row onPress={() => show('favorites')}><Text style={s.rowText}>{a.favorites} ({favorites.length})</Text></Row>
        </View>
        <Text style={s.section}>{a.settingsTitle}</Text>
        <View style={s.group}>
          <Row onPress={() => attempt(() => saveLanguage(lang === 'zh' ? 'en' : 'zh'))}><Text style={s.rowText}>{a.language}: {lang === 'zh' ? '中文' : 'English'}</Text></Row>
          <Row onPress={() => attempt(() => setSoundEnabled(!sound))}><Text style={s.rowText}>{a.soundLabel}: {sound ? a.soundOn : a.manage.switchOff}</Text></Row>
          <Row
            onPress={() => {
              Alerts.setEnabled(!alerts)
              setAlerts(!alerts)
              if (alerts) return
              configureAlerts()
              Alerts.listen(false)
              void askToNotify()
            }}
          >
            <Text style={s.rowText}>{w.alerts}: {alerts ? w.alertsOn : w.alertsOff}</Text>
          </Row>
          {alerts ? <Row onPress={() => (awake ? undefined : Alerts.askBattery())}><Text style={s.rowText}>{w.battery}: {awake ? w.batteryAllowed : w.batteryAsk}</Text></Row> : null}
          <Row onPress={() => show('handle')}><Text style={s.rowText}>{a.changeHandle}</Text></Row>
          <Row onPress={() => show('password')}><Text style={s.rowText}>{a.changePassword}</Text></Row>
          <Row><Text style={s.rowText}>{a.liveChannel}: {a.socketState[socket]}</Text></Row>
          <Row><Text style={s.rowText}>{w.appVersion}: {Shell.version()}</Text></Row>
        </View>
        <Button title={w.lockNow} onPress={() => void lockNow()} />
        <Button title={w.removePhone} kind="plain" onPress={() => void signOut()} />
        <Text style={s.section}>{a.dangerZone}</Text>
        <Button title={a.deleteAccount} kind="danger" onPress={() => show('delete')} />
      </ScrollView>

      {page === 'favorites' ? <Favorites onClose={() => show('')} /> : null}
      <Sheet visible={page === 'handle'} onClose={() => show('')} title={a.changeHandle}>
        <Field label={a.newHandle} value={first} maxLength={HANDLE_MAX} onChangeText={(t) => setFirst(sanitizeHandleInput(t))} />
        {note ? <Text style={s.error}>{note}</Text> : null}
        <Button title={a.changeHandle} busy={busy} disabled={!!checkHandle(first)} onPress={() => void run(() => changeHandle(first, () => undefined), () => { show(''); toast(a.handleChanged) })} />
      </Sheet>
      <Sheet visible={page === 'password'} onClose={() => show('')} title={a.changePassword}>
        <Field label={a.currentPassword} value={first} secureTextEntry onChangeText={setFirst} />
        <Field label={a.newPassword} value={second} secureTextEntry onChangeText={setSecond} />
        {second ? checkPassword(second).map((k) => <Text key={k} style={[s.hint, { color: C.danger }]}>{(m.rule as Record<string, string>)[k]}</Text>) : null}
        {note ? <Text style={s.error}>{note}</Text> : null}
        <Button
          title={a.changePassword}
          busy={busy}
          disabled={!first || checkPassword(second).length > 0}
          onPress={() => void run(() => changePassword(first, second), () => {
            show('')
            // A new password ends the phone's registration: sign in with it and set the codes again.
            void remove().then(() => lockNow()).then(() => useApp.setState({ screen: 'password', notice: () => appText().passwordChanged }))
          })}
        />
      </Sheet>
      <Sheet visible={page === 'delete'} onClose={() => show('')} title={a.deleteAccount}>
        <Text style={s.hint}>{a.deleteAccountHint}</Text>
        {groups.filter((g) => g.ownerId === me.userId).length ? <Text style={s.error}>{a.deleteOwnedGroups(groups.filter((g) => g.ownerId === me.userId).length)}</Text> : null}
        <Field label={a.typeToConfirm(me.handle)} value={first} onChangeText={setFirst} />
        <Field label={a.currentPassword} value={second} secureTextEntry onChangeText={setSecond} />
        {note ? <Text style={s.error}>{note}</Text> : null}
        <Button title={a.deleteAccount} kind="danger" busy={busy} disabled={first !== me.handle || !second} onPress={() => void run(() => quietly(() => deleteAccount(second)), () => void quietly(async () => { await forget(); await lockNow(); useApp.setState({ screen: 'password', notice: null }) }))} />
      </Sheet>
    </View>
  )
}
