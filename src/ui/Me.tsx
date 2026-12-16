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
import { badPasswordChars, checkHandle, checkPassword, HANDLE_MAX, NOTE_MAX, sanitizeHandleInput } from '../../chat-front/src/chat/validation'
import { forget, remove } from '../app/device'
import { lockNow, quietly, useApp } from '../app/lock'
import { useUpdate } from '../app/update'
import { useWords } from '../app/words'
import { Icon } from './icons'
import { Setup } from './Pin'
import { touchUpdate } from './updates'
import { askToNotify, configureAlerts } from '../app/alerts'
import { Alerts, onNative, Shell } from '../native'
import { dateTime } from '../app/dates'
import { a as appText, attempt, Avatar, Button, C, confirm, errorText, Field, Header, HeaderButton, Name, Overlay, Row, s, Sheet, TitleBadge, toast, MenuRow } from './kit'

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
          <HeaderButton title={a.noteNew} icon="plus" onPress={() => setEditing({ id: null, text: '' })} />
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
            placeholderTextColor={C.dim}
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

/** The settings page: the web page's list, with what only the phone has. */
function Settings({ onClose }: { onClose: () => void }) {
  const { a, m, lang } = useLang()
  const w = useWords()
  const { me, sound, groups, socket } = useChat()
  const [page, setPage] = useState<'' | 'handle' | 'delete'>('')
  // As on the web page: a row with a > opens a page.
  const [choose, setChoose] = useState<'' | 'language' | 'sound' | 'alerts'>('')
  const [menu, setMenu] = useState(false)
  const [sub, setSub] = useState<'' | 'account' | 'code' | 'duress'>('')
  const [setting, setSetting] = useState(false)
  const open = (p: typeof sub) => {
    show('')
    setSetting(false)
    setSub(p)
  }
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
  const toggleAlerts = () => {
    Alerts.setEnabled(!alerts)
    setAlerts(!alerts)
    if (alerts) return
    configureAlerts()
    Alerts.listen(false)
    void askToNotify()
  }

  // The header's button and the page's own way back are one function: only then does the button slide the page off.
  const closeSub = () => open('')
  const closeChoose = () => setChoose('')
  const closeMenu = () => setMenu(false)

  type Option = { label: string; on: boolean; apply: () => void }
  const options: { title: string; items: Option[] } | null =
    choose === 'language'
      ? { title: a.language, items: [{ label: '中文', on: lang === 'zh', apply: () => attempt(() => saveLanguage('zh')) }, { label: 'English', on: lang === 'en', apply: () => attempt(() => saveLanguage('en')) }] }
      : choose === 'sound'
        ? { title: a.soundLabel, items: [{ label: a.soundOn, on: sound, apply: () => attempt(() => setSoundEnabled(true)) }, { label: a.manage.switchOff, on: !sound, apply: () => attempt(() => setSoundEnabled(false)) }] }
        : choose === 'alerts'
          ? { title: w.alerts, items: [{ label: w.alertsOn, on: alerts, apply: toggleAlerts }, { label: w.alertsOff, on: !alerts, apply: toggleAlerts }] }
          : null
  return (
    <Overlay animationType="slide" onRequestClose={onClose} color={C.bg}>
      <View style={s.screen}>
        <Header title={a.tabSettings} back={onClose} />
        <ScrollView contentContainerStyle={s.body}>
          <View style={s.group}>
            <MenuRow icon="globe" color="#007aff" title={a.language} value={lang === 'zh' ? '中文' : 'English'} onPress={() => setChoose('language')} />
            <MenuRow icon="volume2" color="#ff2d55" title={a.soundLabel} value={sound ? a.soundOn : a.manage.switchOff} onPress={() => setChoose('sound')} />
            <MenuRow icon="bell" color="#ff3b30" title={w.alerts} value={alerts ? w.alertsOn : w.alertsOff} onPress={() => setChoose('alerts')} />
            {alerts && !awake ? <MenuRow icon="batteryCharging" color="#34c759" title={w.battery} value={w.batteryAsk} onPress={() => Alerts.askBattery()} /> : null}
          </View>
          <View style={s.group}>
            {me.role !== 'admin' ? <MenuRow icon="atSign" color="#5856d6" title={a.changeHandle} value={`@${me.handle}`} onPress={() => show('handle')} /> : null}
            <MenuRow icon="keyRound" color="#8e8e93" title={a.passwordSection} onPress={() => setMenu(true)} />
          </View>
          <View style={s.group}>
            <MenuRow icon="wifi" color="#34c759" title={a.liveChannel} value={a.socketState[socket]} />
            <MenuRow icon="info" color="#8e8e93" title={w.appVersion} value={Shell.version()} />
          </View>
          <View style={s.group}>
            <MenuRow icon="trash2" color="#ff3b30" title={a.deleteAccount} danger onPress={() => show('delete')} />
          </View>
        </ScrollView>
        {options ? (
          <Overlay animationType="slide" onRequestClose={closeChoose} color={C.bg}>
            <View style={s.screen}>
              <Header title={options.title} back={closeChoose} />
              <ScrollView contentContainerStyle={s.body}>
                <View style={s.group}>
          {options.items.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="radio"
              accessibilityState={{ selected: item.on }}
              onPress={() => {
                if (!item.on) item.apply()
              }}
              style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 }}
            >
              <Text style={[s.rowText, { flex: 1 }]}>{item.label}</Text>
              {item.on ? <Icon name="check" size={20} color={C.accent} /> : null}
            </Pressable>
          ))}
                </View>
                {choose === 'sound' ? <Text style={s.hint}>{a.soundHint}</Text> : null}
              </ScrollView>
            </View>
          </Overlay>
        ) : null}
        {menu ? (
          <Overlay animationType="slide" onRequestClose={closeMenu} color={C.bg}>
            <View style={s.screen}>
              <Header title={a.passwordSection} back={closeMenu} />
              <ScrollView contentContainerStyle={s.body}>
                <View style={s.group}>
                  <MenuRow icon="keyRound" color="#8e8e93" title={a.accountPassword} onPress={() => open('account')} />
                  <MenuRow icon="lockKeyhole" color="#ff9500" title={a.code.title} onPress={() => open('code')} />
                  {/* Says nothing about whether there is a duress code: somebody may be looking on. */}
                  <MenuRow icon="shieldAlert" color="#ff3b30" title={a.code.duressTitle} onPress={() => open('duress')} />
                </View>
              </ScrollView>
            </View>
          </Overlay>
        ) : null}
        {sub === 'code' || sub === 'duress' ? (
          <Overlay animationType="slide" onRequestClose={closeSub} color={C.bg}>
            <View style={s.screen}>
              <Header title={sub === 'code' ? a.code.title : a.code.duressTitle} back={closeSub} />
              {setting ? (
                <Setup onDone={() => open('')} />
              ) : (
                <ScrollView contentContainerStyle={s.body}>
                  <View style={s.group}>
                    <MenuRow icon={sub === 'code' ? 'lockKeyhole' : 'shieldAlert'} color={sub === 'code' ? '#ff9500' : '#ff3b30'} title={sub === 'code' ? a.code.change : a.code.duressSet} onPress={() => setSetting(true)} />
                  </View>
                  {sub === 'duress' ? <Text style={s.hint}>{a.code.duressTogether}</Text> : null}
                </ScrollView>
              )}
            </View>
          </Overlay>
        ) : null}
        <Sheet visible={page === 'handle'} onClose={() => show('')} title={a.changeHandle}>
          <Field label={a.newHandle} value={first} maxLength={HANDLE_MAX} onChangeText={(t) => setFirst(sanitizeHandleInput(t))} />
          {note ? <Text style={s.error}>{note}</Text> : null}
          <Button title={a.changeHandle} busy={busy} disabled={!!checkHandle(first)} onPress={() => void run(() => changeHandle(first, () => undefined), () => { show(''); toast(a.handleChanged) })} />
        </Sheet>
        {sub === 'account' ? (
          <Overlay animationType="slide" onRequestClose={closeSub} color={C.bg}>
          <View style={s.screen}>
          <Header title={a.accountPassword} back={closeSub} />
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Field keyboard label={a.currentPassword} value={first} secureTextEntry onChangeText={setFirst} />
          <Field keyboard label={a.newPassword} value={second} secureTextEntry onChangeText={setSecond} />
          {second ? checkPassword(second).filter((k) => k in m.rule).map((k) => <Text key={k} style={[s.hint, { color: C.danger }]}>{(m.rule as Record<string, string>)[k]}</Text>) : null}
          {second && checkPassword(second).includes('chars') ? <Text style={[s.hint, { color: C.danger }]}>{m.badChars(badPasswordChars(second).join(' '))}</Text> : null}
          {note ? <Text style={s.error}>{note}</Text> : null}
          <Button
            title={a.changePassword}
            busy={busy}
            disabled={!first || checkPassword(second).length > 0}
            onPress={() => void run(() => changePassword(first, second), () => {
              open('')
              // A new password ends the phone's registration: sign in with it and set the codes again.
              void remove().then(() => lockNow()).then(() => useApp.setState({ screen: 'password', notice: () => appText().passwordChanged }))
            })}
          />
          </ScrollView>
          </View>
          </Overlay>
        ) : null}
        <Sheet visible={page === 'delete'} onClose={() => show('')} title={a.deleteAccount}>
          <Text style={s.hint}>{a.deleteAccountHint}</Text>
          {groups.filter((g) => g.ownerId === me.userId).length ? <Text style={s.error}>{a.deleteOwnedGroups(groups.filter((g) => g.ownerId === me.userId).length)}</Text> : null}
          <Field label={a.typeToConfirm(me.handle)} value={first} onChangeText={setFirst} />
          <Field keyboard label={a.currentPassword} value={second} secureTextEntry onChangeText={setSecond} />
          {note ? <Text style={s.error}>{note}</Text> : null}
          <Button title={a.deleteAccount} kind="danger" busy={busy} disabled={first !== me.handle || !second} onPress={() => void run(() => quietly(() => deleteAccount(second)), () => void quietly(async () => { await forget(); await lockNow(); useApp.setState({ screen: 'password', notice: null }) }))} />
        </Sheet>
      </View>
    </Overlay>
  )
}

export function Me() {
  const { a } = useLang()
  const w = useWords()
  const { me, usage, favorites } = useChat()
  const update = useUpdate()
  const [page, setPage] = useState<'' | 'favorites' | 'settings'>('')
  useEffect(() => {
    void refreshUsage().catch(() => {})
  }, [])
  if (!me) return null
  // At once, as on the web page: what it deletes comes back with the next password sign-in.
  const signOut = async () => {
    await remove()
    await lockNow()
    useApp.setState({ screen: 'password', notice: null })
  }

  return (
    <View style={s.screen}>
      <Header title={a.tabMe} />
      <ScrollView contentContainerStyle={s.body}>
        {/* Nothing here while there is no newer version. */}
        {update.phase === 'none' ? null : (
          <View style={s.group}>
            <MenuRow
              icon="cloud"
              color="#34c759"
              title={update.phase === 'ready' ? w.updateReady(update.version) : update.phase === 'downloading' ? w.updateDownloading(update.version, update.total > 0 ? Math.min(100, Math.floor((update.done / update.total) * 100)) : 0) : w.updateAvailable(update.version)}
              onPress={() => void touchUpdate(update.phase as 'available' | 'downloading' | 'ready', update.version)}
            />
          </View>
        )}
        <View style={[s.group, { alignItems: 'center', padding: 16, gap: 6 }]}>
          <Avatar userId={me.userId} size={76} role={me.role} />
          <Name text={`@${me.handle}${me.alias ? ` (${me.alias})` : ''}`} center />
          <TitleBadge userId={me.userId} role={me.role} />
        </View>
        {usage ? (
          <View style={[s.group, { padding: 12 }]}>
            <Text style={s.hint}>{a.usageTitle}: {a.usageValue(usage.used, usage.limit)}</Text>
            <Text style={s.hint}>{a.usageFilesTitle}: {a.usageFilesValue(formatBytes(usage.fileBytes ?? 0), usage.fileLimit == null ? null : Math.round(usage.fileLimit / 1_000_000))}</Text>
          </View>
        ) : null}
        <View style={s.group}>
          <MenuRow icon="star" color="#ff9f0a" title={a.favorites} value={favorites.length ? String(favorites.length) : undefined} onPress={() => setPage('favorites')} />
          <MenuRow icon="settings" color="#8e8e93" title={a.tabSettings} onPress={() => setPage('settings')} />
        </View>
        <Button title={w.lockNow} onPress={() => void lockNow()} />
        <View style={s.group}>
          <Row onPress={() => void signOut()}>
            <Text style={[s.rowText, { flex: 1, textAlign: 'center', color: C.danger }]}>{w.removePhone}</Text>
          </Row>
        </View>
      </ScrollView>
      {page === 'favorites' ? <Favorites onClose={() => setPage('')} /> : null}
      {page === 'settings' ? <Settings onClose={() => setPage('')} /> : null}
    </View>
  )
}
