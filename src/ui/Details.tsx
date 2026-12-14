/** What can be seen and done about a contact or a group. */
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import {
  addToCall, adminSetAlias, deleteGroup, inviteToGroup, kickMember, leaveGroup, muteGroup, openConversation, rekeyGroup, removeContact, setContactNick, setMemberDelete, takeOverGroup, transferGroup,
} from '../../chat-front/src/chat/client'
import { contactLabel, hasPermission, nameText, useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { HANDLE_MAX, NICK_MAX, sanitizeHandleInput } from '../../chat-front/src/chat/validation'
import { attempt, Avatar, Button, C, confirm, errorText, Field, Header, MenuRow, Name, Overlay, Row, s, Sheet, Tag, TitleBadge, toast } from './kit'
import { Notebook } from './Notebook'

const Page = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
  <Overlay animationType="slide" onRequestClose={onClose}>
    <View style={s.screen}>
      <Header title={title} back={onClose} />
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  </Overlay>
)

export function ContactInfo({ userId, onClose }: { userId: string; onClose: () => void }) {
  const { a } = useLang()
  const contact = useChat((st) => st.contacts.find((c) => c.userId === userId))
  const isAdmin = useChat((st) => hasPermission(st, 'users.manage'))
  const [nick, setNick] = useState(contact?.nick ?? '')
  const [alias, setAlias] = useState(contact?.alias ?? '')
  const [notebook, setNotebook] = useState(false)
  if (!contact) return null
  return (
    <Page title={a.contactInfo} onClose={onClose}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Avatar userId={userId} size={76} role={contact.role} />
        <Name center text={contactLabel(contact)} />
        <TitleBadge userId={userId} role={contact.role} />
        {contact.deleted ? <Tag text={a.deletedTag} /> : null}
      </View>
      {/* The shared notebook is opened from here, as on the web page. */}
      {contact.key && !contact.deleted ? (
        <View style={s.group}>
          <MenuRow icon="notebookPen" color="#ff9f0a" title={a.notebook.title} onPress={() => setNotebook(true)} />
        </View>
      ) : null}
      {notebook && contact.key ? <Notebook conv={contact.convId} chatKey={contact.key} onClose={() => setNotebook(false)} /> : null}
      <Field label={a.nickLabel} value={nick} maxLength={NICK_MAX * 2} placeholder={a.nickPlaceholder(NICK_MAX)} onChangeText={(t) => setNick(Array.from(t).slice(0, NICK_MAX).join(''))} />
      <Button title={a.saveNick} onPress={() => attempt(async () => { await setContactNick(userId, nick); onClose() })} />
      {isAdmin && contact.role !== 'admin' && !contact.deleted ? (
        <>
          <Field label={a.aliasLabel} value={alias} maxLength={HANDLE_MAX} placeholder={a.aliasPlaceholder} onChangeText={(t) => setAlias(sanitizeHandleInput(t))} />
          <Button title={a.aliasSave} kind="plain" onPress={() => attempt(async () => { await adminSetAlias(userId, alias); toast(a.aliasSaved) })} />
        </>
      ) : null}
      <Button
        title={a.removeContact}
        kind="danger"
        onPress={async () => {
          const name = nameText(contact.handle, contact.aliased)
          if (!(await confirm({ title: a.confirmRemove(name), body: a.removeContactBody, danger: true, yes: a.removeContact }))) return
          onClose()
          attempt(async () => {
            await openConversation(null)
            await removeContact(userId)
          })
        }}
      />
    </Page>
  )
}

export function GroupInfo({ gid, onClose }: { gid: string; onClose: () => void }) {
  const { a, m } = useLang()
  const group = useChat((st) => st.groups.find((g) => g.id === gid))
  const me = useChat((st) => st.me)
  const contacts = useChat((st) => st.contacts)
  const can = useChat((st) => st.permissions)
  const [handle, setHandle] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [member, setMember] = useState<string | null>(null)
  if (!group || !me) return null
  const owner = group.ownerId === me.userId
  const admin = me.role === 'admin'
  const moderator = owner || admin
  const chosen = group.members.find((x) => x.userId === member)
  const label = (x: (typeof group.members)[number]) => contactLabel({ ...x, nick: contacts.find((c) => c.userId === x.userId)?.nick })

  const invite = async () => {
    setBusy(true)
    setNote(null)
    try {
      const who = await inviteToGroup(gid, handle)
      setNote(a.invited(who))
      setHandle('')
    } catch (e) {
      setNote(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const leaving = (title: string, run: () => Promise<unknown>, danger = true) => async () => {
    if (!(await confirm({ title, danger }))) return
    onClose()
    attempt(async () => {
      await openConversation(null)
      await run()
    })
  }

  return (
    <Page title={a.groupInfo} onClose={onClose}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Avatar userId={gid} size={76} />
        <Name text={group.name} center />
        <Text style={s.hint}>{a.members(group.members.length, group.max)}</Text>
      </View>
      {group.needsRekey ? (
        <>
          <Text style={s.error}>{a.needsRekey}</Text>
          {moderator ? <Button title={a.rekey} onPress={() => attempt(() => rekeyGroup(gid))} /> : null}
        </>
      ) : null}
      {moderator ? (
        <>
          <Field label={a.inviteMember} value={handle} maxLength={HANDLE_MAX} placeholder={m.handle} onChangeText={(t) => setHandle(sanitizeHandleInput(t))} />
          <Button title={a.invite} busy={busy} disabled={!handle} onPress={() => void invite()} />
          {note ? <Text style={s.hint}>{note}</Text> : null}
        </>
      ) : null}
      <View style={s.group}>
        {group.members.map((x) => (
          <Row key={x.userId} onPress={moderator && x.userId !== me.userId ? () => setMember(x.userId) : undefined}>
            <Avatar userId={x.userId} role={x.role} />
            <View style={{ flex: 1 }}>
              <Name text={label(x)} />
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {x.userId === group.ownerId ? <Tag text={a.owner} /> : null}
                {group.mutedUsers?.includes(x.userId) ? <Tag text={a.mutedBadge} /> : null}
              </View>
            </View>
            <TitleBadge userId={x.userId} role={x.role} />
          </Row>
        ))}
      </View>
      {moderator ? (
        <>
          <Button title={group.muted ? a.unmuteAll : a.muteAll} kind="plain" onPress={() => attempt(() => muteGroup(gid, !group.muted))} />
          <Text style={s.hint}>{a.muteAllHint}</Text>
          <Button title={group.memberDelete === false ? a.allowDelete : a.forbidDelete} kind="plain" onPress={() => attempt(() => setMemberDelete(gid, group.memberDelete === false))} />
        </>
      ) : null}
      {!owner && can.includes('groups.take_over') ? <Button title={a.takeOver} kind="plain" onPress={async () => { if (await confirm({ title: a.confirmTakeOver })) attempt(() => takeOverGroup(gid)) }} /> : null}
      {owner ? <Text style={s.hint}>{a.ownerMustTransfer}</Text> : <Button title={a.leave} kind="danger" onPress={leaving(a.leave, () => leaveGroup(gid))} />}
      {owner || can.includes('groups.delete_any') ? <Button title={a.deleteGroup} kind="danger" onPress={leaving(a.confirmDeleteGroup, () => deleteGroup(gid))} /> : null}

      <Sheet visible={!!chosen} onClose={() => setMember(null)} title={chosen ? label(chosen) : ''}>
        {chosen && chosen.role !== 'admin' && chosen.userId !== group.ownerId ? (
          <>
            <Button
              title={group.mutedUsers?.includes(chosen.userId) ? a.unmuteMember : a.muteMember}
              kind="plain"
              onPress={() => { setMember(null); attempt(() => muteGroup(gid, !group.mutedUsers?.includes(chosen.userId), chosen.userId)) }}
            />
            <Button title={a.kick} kind="danger" onPress={async () => { const x = chosen; setMember(null); if (await confirm({ title: a.confirmKick(label(x)), danger: true })) attempt(() => kickMember(gid, x.userId)) }} />
          </>
        ) : null}
        {chosen && owner ? (
          <Button title={a.transfer} kind="plain" onPress={async () => { const x = chosen; setMember(null); if (await confirm({ title: a.confirmTransfer(label(x)) })) attempt(() => transferGroup(gid, x.userId)) }} />
        ) : null}
        <Button title={a.cancel} kind="plain" onPress={() => setMember(null)} />
      </Sheet>
      <Text style={[s.hint, { color: C.dim }]}>{a.transferPowers}</Text>
    </Page>
  )
}
