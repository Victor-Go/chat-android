/** A message that arrives while the call covers the screen is announced over it: who wrote, never what. */
import { useEffect, useState } from 'react'
import { Pressable, Text } from 'react-native'
import { openConversation } from '../../chat-front/src/chat/client'
import { nameText, useChat, type ChatState } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { s } from './kit'

/** The chat somebody else just wrote in, if the change brought a message. */
function arrived(now: ChatState, before: ChatState): string | null {
  for (const [conv, n] of Object.entries(now.unread)) if (n > (before.unread[conv] ?? 0)) return conv
  // The chat that lies open under the call counts no unread messages.
  const open = now.activeConv
  if (!open || before.activeConv !== open) return null
  const last = now.messages[open]?.at(-1)
  const had = before.messages[open]?.at(-1)
  return last && had && !last.mine && last.seq > had.seq ? open : null
}

export function CallNotice({ onOpen }: { onOpen: () => void }) {
  const { a } = useLang()
  const [conv, setConv] = useState<string | null>(null)
  const name = useChat((st) => {
    const contact = st.contacts.find((c) => c.convId === conv)
    if (contact) return nameText(contact.handle, contact.aliased)
    return st.groups.find((g) => g.id === conv)?.name ?? (conv === st.official ? a.officialTitle : '')
  })
  useEffect(
    () =>
      useChat.subscribe((now, before) => {
        const from = arrived(now, before)
        if (from) setConv(from)
      }),
    [],
  )
  useEffect(() => {
    if (!conv) return
    const t = setTimeout(() => setConv(null), 6000)
    return () => clearTimeout(t)
  }, [conv])
  if (!conv) return null
  return (
    <Pressable
      accessibilityRole="button"
      style={[s.toast, { top: 12, bottom: undefined, zIndex: 10, elevation: 10, backgroundColor: '#2f81f7' }]}
      onPress={() => {
        setConv(null)
        useChat.setState({ section: 'contacts' })
        onOpen()
        void openConversation(conv)
      }}
    >
      <Text style={{ color: '#fff', fontSize: 15 }}>{a.notifyTitle(name)}</Text>
    </Pressable>
  )
}
