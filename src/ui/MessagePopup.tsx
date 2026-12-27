/** The message that just arrived in a chat not being read, as the web page shows it: who wrote it, what it says, a tap opens the chat. */
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { openConversation, POPUP_MS } from '../../chat-front/src/chat/client'
import { officialText } from '../../chat-front/src/chat/official'
import { contactLabel, nameText, useChat, type Msg } from '../../chat-front/src/chat/store'
import { stripControls } from '../../chat-front/src/chat/text'
import { useLang } from '../../chat-front/src/chat/useChat'
import { OFFICIAL_ID } from '../../chat-front/src/chat/avatar'
import { formatDuration } from '../../chat-front/src/chat/voice'
import { Icon } from './icons'
import { Avatar, C, Name } from './kit'
import { themed } from './theme'

export function MessagePopup() {
  const { a } = useLang()
  const [popup, setPopup] = useState<{ conv: string; msg: Msg } | null>(null)
  const { contacts, groups, official, activeConv, section } = useChat()

  // A count of unread messages that goes up means one arrived in a chat that is not being read. Counts read at sign-in are not news.
  useEffect(
    () =>
      useChat.subscribe((s, before) => {
        if (s.unread === before.unread || s.phase !== 'ready' || before.phase !== 'ready') return
        for (const [conv, n] of Object.entries(s.unread)) {
          if (n <= (before.unread[conv] ?? 0)) continue
          const msg = [...(s.messages[conv] ?? [])].reverse().find((m) => !m.mine && !m.deleted)
          if (msg) setPopup({ conv, msg })
        }
      }),
    [],
  )
  useEffect(() => {
    if (!popup) return
    const gone = setTimeout(() => setPopup(null), POPUP_MS)
    return () => clearTimeout(gone)
  }, [popup])

  if (!popup || (section === 'contacts' && popup.conv === activeConv)) return null
  const { conv, msg } = popup
  const group = groups.find((g) => g.id === conv)
  const isOfficial = conv === official
  const contact = contacts.find((c) => (group ? c.userId === msg.senderId : c.convId === conv))
  if (!group && !isOfficial && !contact) return null
  const member = group?.members.find((x) => x.userId === msg.senderId)
  const name = isOfficial ? a.officialTitle : contact ? contactLabel(contact) : member ? nameText(member.handle, member.aliased) : group!.name
  const p = msg.payload
  const body = isOfficial
    ? (officialText(a, msg.kind, msg.data) ?? (msg.kind === 'card' ? a.cardTitle : a.officialUnknown))
    : p?.k === 'text' ? stripControls(p.text)
    : p?.k === 'voice' ? a.voiceMessage
    : p?.k === 'image' ? a.imageMessage : p?.k === 'file' ? `${a.fileMessage} ${p.file.name}`
    : p?.k === 'call'
      ? p.call.outcome === 'answered' ? a.callRecord.answered(formatDuration(p.call.sec * 1000)) : p.call.outcome === 'noanswer' || p.call.outcome === 'cancelled' ? a.callRecord.missed : p.call.outcome === 'declined' ? a.callRecord.declinedByMe : a.callRecord.failed
      : a.undecryptable
  return <Card name={name} where={group && name !== group.name ? group.name : ''} body={body} userId={isOfficial ? OFFICIAL_ID : msg.senderId} role={isOfficial ? undefined : msg.role}
    onClose={() => setPopup(null)}
    onOpen={() => {
      setPopup(null)
      useChat.setState({ section: 'contacts' })
      void openConversation(conv)
    }}
  />
}

function Card({ name, where, body, userId, role, onOpen, onClose }: { name: string; where: string; body: string; userId: string; role?: string; onOpen: () => void; onClose: () => void }) {
  const { a } = useLang()
  const inset = useSafeAreaInsets()
  return (
    <View style={[styles.card, { top: Math.max(8, inset.top ? 8 : 0) }]} accessibilityLiveRegion="polite">
      <Pressable accessibilityRole="button" onPress={onOpen} style={styles.open}>
        <Avatar userId={userId} size={52} role={role} />
        <View style={{ flex: 1 }}>
          {/* A name is never cut: one that does not fit scrolls. */}
          <View style={{ paddingRight: 40 }}>
            <Name text={where ? `${name} · ${where}` : name} style={styles.name} />
          </View>
          <Text numberOfLines={1} style={styles.body}>{body}</Text>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={a.close} onPress={onClose} style={styles.close}>
        <Icon name="x" size={16} color={C.dim} />
      </Pressable>
    </View>
  )
}

const styles = themed(() => ({
  card: { position: 'absolute', left: 8, right: 8, zIndex: 30, backgroundColor: C.popup, borderWidth: 1, borderColor: C.line, borderRadius: 28, elevation: 10 },
  open: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 16, paddingHorizontal: 18 },
  name: { fontSize: 17, fontWeight: '700', color: C.text },
  body: { marginTop: 2, fontSize: 15, color: C.dim },
  close: { position: 'absolute', top: 12, right: 14, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
}))
