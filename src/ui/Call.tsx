/** The call on screen: ringing, calling, talking; and the phone's side of it (where the sound goes, the sensor, the service). */
import { useEffect, useState } from 'react'
import { PermissionsAndroid, Platform, Pressable, ScrollView, Text, View, type Permission } from 'react-native'
import { addToCall, answerCall, declineCall, endCallForAll, hangUpCall, removeFromCall, setCallMuted } from '../../chat-front/src/chat/client'
import { contactLabel, nameText, useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { formatDuration } from '../../chat-front/src/chat/voice'
import { useWords } from '../app/words'
import { Audio, onNative, type AudioState } from '../native'
import { Avatar, Button, C, Name, s, Sheet } from './kit'

const routeName = {
  zh: { earpiece: '听筒', speaker: '免提', bluetooth: '蓝牙', wired: '耳机' },
  en: { earpiece: 'Earpiece', speaker: 'Speaker', bluetooth: 'Bluetooth', wired: 'Headset' },
}
const DARK = '#101418'
const KEY = '#2d333b'

/** `small`: allowed to be folded into a bar, so that the chats can be used during the call. */
export function Call({ small }: { small?: boolean }) {
  const { a, lang } = useLang()
  const call = useChat((st) => st.call)
  const contacts = useChat((st) => st.contacts)
  const canConference = useChat((st) => st.account.canConference)
  const [audio, setAudio] = useState<AudioState>({ inCall: false, route: 'earpiece', available: [], proximity: false })
  const [now, setNow] = useState(Date.now())
  const [adding, setAdding] = useState(false)
  const [folded, setFolded] = useState(false)
  const w = useWords()
  // A new call, or one that rings or ends, is shown whole.
  useEffect(() => setFolded(false), [call?.id])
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

  if (folded && small && talking) {
    return (
      <Pressable onPress={() => setFolded(false)} style={{ position: 'absolute', top: 54, left: 8, right: 8, backgroundColor: '#1f6f43', borderRadius: 10, padding: 10 }}>
        <Text style={{ color: '#fff', textAlign: 'center' }}>{who(main)} · {status} · {w.backToCall}</Text>
      </Pressable>
    )
  }

  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: DARK, paddingTop: 40 }}>
      {small && talking ? (
        <View style={{ position: 'absolute', top: 4, left: 8, zIndex: 1 }}>
          <Button title={w.fold} kind="plain" onPress={() => setFolded(true)} />
        </View>
      ) : null}
      <ScrollView contentContainerStyle={{ alignItems: 'center', gap: 14, padding: 20 }}>
        <Avatar userId={main} size={96} />
        <Name center text={who(main)} style={{ color: '#fff', fontSize: 22 }} />
        <Text style={{ color: '#c9d1d9', fontSize: 16 }}>{status}</Text>
        {call.phase !== 'ended' && call.phase !== 'ringing'
          ? call.members.map((x) => (
              <View key={x.userId} style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Avatar userId={x.userId} size={34} />
                <View style={{ flex: 1 }}>
                  <Name text={who(x.userId)} style={{ color: '#fff' }} />
                  <Text style={{ color: '#8b949e', fontSize: 12 }}>
                    {x.state === 'failed' ? a.call.memberFailed
                      : x.net ? (x.net.waiting ? a.call.relayWaiting : x.net.path === 'none' ? a.call.pathNone : `${x.net.path === 'relay' ? a.call.pathRelay : a.call.pathDirect} · ${x.net.flowing ? a.call.hearing : a.call.silent}`)
                      : x.state === 'ringing' ? a.call.calling : a.call.connecting}
                  </Text>
                </View>
                {call.host && call.members.length > 1 ? <Button title={a.call.remove} kind="plain" onPress={() => removeFromCall(x.userId)} /> : null}
              </View>
            ))
          : null}
      </ScrollView>
      <View style={{ padding: 20, gap: 10 }}>
        {call.phase === 'ringing' ? (
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <Button title={a.call.decline} kind="danger" style={{ flex: 1 }} onPress={declineCall} />
            <Button title={a.call.accept} style={{ flex: 1, backgroundColor: C.ok }} onPress={() => void answerCall()} />
          </View>
        ) : call.phase !== 'ended' ? (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              <Button title={call.muted ? a.call.unmute : a.call.mute} style={{ backgroundColor: call.muted ? C.accent : KEY }} onPress={() => setCallMuted(!call.muted)} />
              {(['earpiece', 'speaker', 'bluetooth', 'wired'] as const)
                .filter((r) => audio.available.includes(r))
                .map((r) => (
                  <Button key={r} title={routeName[lang][r]} style={{ backgroundColor: audio.route === r ? C.accent : KEY }} onPress={() => Audio.setRoute(r)} />
                ))}
              {call.host && canConference && call.members.length < 3 ? <Button title={a.call.add} style={{ backgroundColor: KEY }} onPress={() => setAdding(true)} /> : null}
              {call.host && call.members.length > 1 ? <Button title={a.call.endAll} kind="danger" onPress={endCallForAll} /> : null}
            </View>
            <Button title={a.call.hangUp} kind="danger" onPress={hangUpCall} />
          </>
        ) : null}
      </View>
      <Sheet visible={adding} onClose={() => setAdding(false)} title={a.call.addTitle}>
        {candidates.length ? (
          candidates.map((c) => <Button key={c.userId} title={contactLabel(c)} kind="plain" onPress={() => { setAdding(false); void addToCall(c.userId) }} />)
        ) : (
          <Text style={s.hint}>{a.call.noCandidates}</Text>
        )}
      </Sheet>
    </View>
  )
}
