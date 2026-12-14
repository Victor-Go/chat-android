/** The call on screen: ringing, calling, talking; and the phone's side of it (where the sound goes, the sensor, the service). */
import { useEffect, useState } from 'react'
import { PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Text, View, type Permission } from 'react-native'
import { addToCall, answerCall, declineCall, endCallForAll, hangUpCall, removeFromCall, resumeView, setCallMuted } from '../../chat-front/src/chat/client'
import { contactLabel, nameText, useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { formatDuration } from '../../chat-front/src/chat/voice'
import { useWords } from '../app/words'
import { setCallOver } from '../platform/browser'
import { CallNotice } from './CallNotice'
import { FloatingCall } from './FloatingCall'
import { Audio, onNative, type AudioState } from '../native'
import { Icon, type IconName } from './icons'
import { Avatar, C, Name, Overlay, s, Sheet, TitleBadge } from './kit'

const routeName = {
  zh: { earpiece: '听筒', speaker: '免提', bluetooth: '蓝牙', wired: '耳机' },
  en: { earpiece: 'Earpiece', speaker: 'Speaker', bluetooth: 'Bluetooth', wired: 'Headset' },
}
const DARK = '#101418'
const KEY = '#2d333b'
const FG = '#ffffff'
const MUTED = '#8b949e'

/** One round button of the call, as on the web page: an icon, filled white while it is on. */
function Round({ icon, label, onPress, on, color }: { icon: IconName; label: string; onPress: () => void; on?: boolean; color?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={on === undefined ? undefined : { selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.round, { backgroundColor: color ?? (on ? FG : KEY) }, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} size={26} color={on && !color ? DARK : FG} />
    </Pressable>
  )
}

/** Taking somebody out, and ending the call for all, take two taps: the first one asks. */
function Twice({ title, asking, onPress }: { title: string; asking: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.twice, asking && { backgroundColor: C.danger }]}>
      <Text style={{ color: asking ? FG : '#ff6b6b', fontSize: 13, textAlign: 'center' }}>{title}</Text>
    </Pressable>
  )
}

/** `small`: allowed to be folded into a small window, so that the chats can be used during the call. */
export function Call({ small }: { small?: boolean }) {
  const { a, lang } = useLang()
  const call = useChat((st) => st.call)
  const contacts = useChat((st) => st.contacts)
  const canConference = useChat((st) => st.account.canConference)
  const [audio, setAudio] = useState<AudioState>({ inCall: false, route: 'earpiece', available: [], proximity: false })
  const [now, setNow] = useState(Date.now())
  const [adding, setAdding] = useState(false)
  const [folded, setFolded] = useState(false)
  const [asking, setAsking] = useState('') // whom "take out" was tapped for once; "*" is the whole call
  const w = useWords()
  // A new call is shown whole.
  useEffect(() => {
    setFolded(false)
    setAsking('')
    setAdding(false)
  }, [call?.id])
  // Under a full-screen call nothing counts as read.
  const whole = !!call && !(folded && small)
  useEffect(() => {
    setCallOver(whole)
    if (!whole) resumeView()
    return () => setCallOver(false)
  }, [whole])
  const talking = !!call && (call.phase === 'calling' || call.phase === 'connecting' || call.phase === 'active')

  useEffect(() => onNative<AudioState>('chatAudioState', setAudio), [])
  useEffect(() => {
    if (!talking) return
    let ended = false
    void (async () => {
      const wanted: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO]
      if (Number(Platform.Version) >= 31) wanted.push(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)
      if (Number(Platform.Version) >= 33) wanted.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
      await PermissionsAndroid.requestMultiple(wanted)
      if (!ended) Audio.startCall()
    })()
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      ended = true
      clearInterval(t)
      Audio.endCall()
    }
  }, [talking])

  if (!call) return null
  const who = (userId: string) => {
    const contact = contacts.find((c) => c.userId === userId)
    if (contact) return contactLabel(contact)
    const seen = call.seen?.find((x) => x.userId === userId)
    return seen ? nameText(seen.handle, seen.aliased) : '…'
  }
  const main = call.members[0]?.userId ?? call.userId
  const status =
    call.phase === 'ringing' ? a.call.incoming
    : call.phase === 'calling' ? a.call.calling
    : call.phase === 'connecting' ? a.call.connecting
    : call.phase === 'ended' ? (call.reason ? a.call.reasons[call.reason] : a.call.reasons.ended)
    : call.startedAt ? formatDuration(now - call.startedAt) : a.call.title
  const candidates = contacts.filter((c) => !c.deleted && c.key && !call.members.some((x) => x.userId === c.userId))

  const time = call.phase === 'active' && call.startedAt ? formatDuration(now - call.startedAt) : '…'
  if (folded && small) {
    return call.phase === 'ended' ? null : <FloatingCall userId={main} time={time} label={`${who(main)} · ${w.backToCall}`} onOpen={() => setFolded(false)} />
  }

  const roleOf = (userId: string) => contacts.find((c) => c.userId === userId)?.role
  const live = call.phase === 'connecting' || call.phase === 'active'
  const going = call.phase === 'calling' || live
  const group = call.members.length > 1
  const hosting = call.host === true && group && going
  const canAdd = canConference && call.host === true && going && call.members.length < 3
  const twice = (key: string, act: () => void) => () => {
    if (asking !== key) return setAsking(key)
    setAsking('')
    act()
  }
  const route = (to: 'speaker' | 'bluetooth') => Audio.setRoute(audio.route === to ? (audio.available.includes('wired') ? 'wired' : 'earpiece') : to)
  const netText = (n: NonNullable<(typeof call.members)[number]['net']>) =>
    `${n.waiting ? a.call.relayWaiting : n.path === 'none' ? a.call.pathNone : `${n.path === 'relay' ? a.call.pathRelay : a.call.pathDirect} · ${n.flowing ? a.call.hearing : a.call.silent}`}${n.delayMs === undefined ? '' : ` · ${a.call.delay(n.delayMs)}`}`

  const screen = (
    <View style={{ flex: 1, backgroundColor: DARK }}>
      {small && talking ? (
        <Pressable accessibilityRole="button" accessibilityLabel={w.fold} onPress={() => setFolded(true)} style={styles.fold}>
          <Icon name="chevronDown" size={28} color={FG} />
        </Pressable>
      ) : null}
      <ScrollView contentContainerStyle={styles.body}>
        {group ? (
          <View style={styles.people}>
            {call.members.map((x) => (
              <View key={x.userId} style={styles.person}>
                <View style={{ opacity: x.state === 'failed' ? 0.35 : x.state === 'connected' ? 1 : 0.55 }}>
                  <Avatar userId={x.userId} size={72} role={roleOf(x.userId)} />
                </View>
                <Name center text={who(x.userId)} style={{ color: FG, fontSize: 14 }} />
                <View style={styles.badge}>
                  <TitleBadge userId={x.userId} role={roleOf(x.userId)} />
                </View>
                <Text style={styles.state}>{x.state === 'ringing' ? a.call.calling : x.state === 'connecting' ? a.call.connecting : x.state === 'failed' ? a.call.memberFailed : ''}</Text>
                {hosting ? <Twice title={asking === x.userId ? a.call.confirm : a.call.remove} asking={asking === x.userId} onPress={twice(x.userId, () => removeFromCall(x.userId))} /> : null}
              </View>
            ))}
          </View>
        ) : (
          <>
            <Avatar userId={main} size={120} role={roleOf(main)} />
            <Name center text={who(main)} style={{ color: FG, fontSize: 22 }} />
            <TitleBadge userId={main} role={roleOf(main)} />
          </>
        )}
        <Text style={{ color: call.phase === 'ended' ? FG : MUTED, fontSize: 16, fontVariant: ['tabular-nums'] }}>{status}</Text>
        {live
          ? call.members
              // Somebody who is still being rung has no connection to report on.
              .filter((x) => x.net && x.state !== 'ringing')
              .map((x) => (
                <Text key={x.userId} style={{ color: x.net!.flowing ? '#3fb950' : MUTED, fontSize: 12, textAlign: 'center' }}>
                  {group ? `${who(x.userId)}: ` : ''}
                  {netText(x.net!)}
                </Text>
              ))
          : null}
      </ScrollView>
      <View style={styles.foot}>
        {hosting ? <Twice title={asking === '*' ? a.call.confirmEndAll : a.call.endAll} asking={asking === '*'} onPress={twice('*', endCallForAll)} /> : null}
        <View style={styles.actions}>
          {call.phase === 'ringing' ? (
            <>
              <Round icon="phoneOff" label={a.call.decline} color={C.danger} onPress={declineCall} />
              <Round icon="phone" label={a.call.accept} color={C.ok} onPress={() => void answerCall()} />
            </>
          ) : call.phase !== 'ended' ? (
            <>
              {live ? <Round icon={call.muted ? 'micOff' : 'mic'} label={call.muted ? a.call.unmute : a.call.mute} on={call.muted} onPress={() => setCallMuted(!call.muted)} /> : null}
              {audio.available.includes('speaker') ? <Round icon="volume2" label={routeName[lang].speaker} on={audio.route === 'speaker'} onPress={() => route('speaker')} /> : null}
              {audio.available.includes('bluetooth') ? <Round icon="bluetooth" label={routeName[lang].bluetooth} on={audio.route === 'bluetooth'} onPress={() => route('bluetooth')} /> : null}
              {canAdd ? <Round icon="userPlus" label={a.call.add} on={adding} onPress={() => setAdding(true)} /> : null}
              <Round icon="phoneOff" label={a.call.hangUp} color={C.danger} onPress={hangUpCall} />
            </>
          ) : null}
        </View>
      </View>
      <Sheet visible={adding && canAdd} onClose={() => setAdding(false)} title={a.call.addTitle}>
        {candidates.length ? (
          candidates.map((c) => (
            <Pressable key={c.userId} accessibilityRole="button" onPress={() => { setAdding(false); void addToCall(c.userId) }} style={styles.pick}>
              <Avatar userId={c.userId} size={36} role={c.role} />
              <View style={{ flex: 1 }}>
                <Name text={contactLabel(c)} />
              </View>
              <Icon name="userPlus" size={20} color={C.accent} />
            </Pressable>
          ))
        ) : (
          <Text style={s.hint}>{a.call.noCandidates}</Text>
        )}
      </Sheet>
      {small ? <CallNotice onOpen={() => setFolded(true)} /> : null}
    </View>
  )
  // Over everything, also over a page opened earlier; when the app is covered, the unlock bar has to lie over it instead.
  return small ? (
    <Overlay color={DARK} swipe={false} animationType="fade" onRequestClose={() => { if (talking) setFolded(true) }}>
      {screen}
    </Overlay>
  ) : (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>{screen}</View>
  )
}

const styles = StyleSheet.create({
  fold: { position: 'absolute', top: 6, left: 8, zIndex: 1, padding: 8 },
  body: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 48 },
  people: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14 },
  person: { width: 104, alignItems: 'center', gap: 3 },
  // Always there, so that cards with and without a badge have the same rows.
  badge: { minHeight: 18, justifyContent: 'center' },
  state: { color: MUTED, fontSize: 12, lineHeight: 17, height: 17 },
  twice: { alignSelf: 'center', minHeight: 32, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 16 },
  foot: { paddingHorizontal: 16, paddingBottom: 28, paddingTop: 8, gap: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 20 },
  round: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
})
