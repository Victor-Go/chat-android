/** Requests, groups and contacts, newest first, with "add contact" and "new group". */
import { useMemo, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { acceptRequest, createGroup, declineRequest, openConversation, requestContact } from '../../chat-front/src/chat/client'
import { OFFICIAL_ID } from '../../chat-front/src/chat/avatar'
import { contactLabel, hasPermission, nameText, useChat, adminsToOffer } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { checkHandle, HANDLE_MAX, sanitizeHandleInput } from '../../chat-front/src/chat/validation'
import { useApp } from '../app/lock'
import { attempt, Avatar, Button, C, errorText, Field, Header, HeaderButton, Name, Row, s, Sheet, TitleBadge, Unread } from './kit'

export function Chats() {
  const { a, m } = useLang()
  const { contacts, groups, requests, unread, mentions, lastActive, official, account, adminList, me, socket, userIds } = useChat()
  const canCreate = useChat((st) => hasPermission(st, 'groups.create'))
  const [adding, setAdding] = useState(false)
  const [making, setMaking] = useState(false)
  const [handle, setHandle] = useState('')
  const [group, setGroup] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const byRecent = <T,>(list: T[], id: (x: T) => string) => [...list].sort((x, y) => (lastActive[id(y)] ?? 0) - (lastActive[id(x)] ?? 0))
  const people = useMemo(() => byRecent(contacts, (c) => c.convId), [contacts, lastActive])
  const rooms = useMemo(() => byRecent(groups, (g) => g.id), [groups, lastActive])
  const open = requests.filter((r) => r.status === 'pending')

  const add = async (target: string) => {
    if (checkHandle(target)) return setMessage(m.handleProblem.chars)
    setBusy(true)
    setMessage(null)
    try {
      await requestContact(target, () => undefined)
      setMessage(a.addContactDone)
      setHandle('')
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={s.screen}>
      <Header title={a.tabContacts}>
        <Text style={s.hint}>{socket === 'open' ? '' : (a.socketState[socket] ?? '')}</Text>
        <HeaderButton title={a.addContactTitle} icon="userPlus" onPress={() => { setMessage(null); setAdding(true) }} />
        {canCreate ? <HeaderButton title={a.newGroup} icon="users" onPress={() => setMaking(true)} /> : null}
      </Header>
      <ScrollView contentContainerStyle={s.body}>
        {open.length ? (
          <>
            <Text style={s.section}>{a.requests}</Text>
            <View style={s.group}>
              {open.map((r) => (
                <Row key={r.id}>
                  <Avatar userId={r.user.userId} role={r.user.role} />
                  <View style={{ flex: 1 }}>
                    <Name text={nameText(r.user.handle, r.user.aliased)} />
                    <Text style={s.hint}>{r.direction === 'in' ? (r.viaCard ? a.incomingViaCard : a.incoming) : a.outgoing}</Text>
                  </View>
                  {r.direction === 'in' ? (
                    <>
                      <Button title={a.accept} onPress={() => attempt(() => acceptRequest(r.id))} />
                      <Button title={a.decline} kind="plain" onPress={() => attempt(() => declineRequest(r.id))} />
                    </>
                  ) : null}
                </Row>
              ))}
            </View>
          </>
        ) : null}
        {official ? (
          <View style={s.group}>
            <Row onPress={() => void openConversation(official)}>
              <Avatar userId={OFFICIAL_ID} />
              <View style={{ flex: 1 }}>
                <Name text={a.officialTitle} />
              </View>
              <Unread n={unread[official] ?? 0} />
            </Row>
          </View>
        ) : null}
        {rooms.length ? (
          <>
            <Text style={s.section}>{a.groups}</Text>
            <View style={s.group}>
              {rooms.map((g) => (
                <Row key={g.id} onPress={() => void openConversation(g.id)}>
                  <Avatar userId={g.id} />
                  <View style={{ flex: 1 }}>
                    <Name text={g.name} />
                    <Text style={s.hint}>{a.memberCount(g.members.length)}</Text>
                  </View>
                  <Unread n={unread[g.id] ?? 0} mention={mentions[g.id]} />
                </Row>
              ))}
            </View>
          </>
        ) : null}
        <Text style={s.section}>{a.contacts}</Text>
        {people.length ? (
          <View style={s.group}>
            {people.map((c) => (
              <Row key={c.userId} onPress={() => void openConversation(c.convId)}>
                <Avatar userId={c.userId} role={c.role} />
                <View style={{ flex: 1 }}>
                  <Name text={contactLabel(c)} />
                  {userIds ? <Text style={s.hint} selectable>ID {c.userId}</Text> : null}
                  {c.deleted ? <Text style={s.hint}>{a.deletedTag}</Text> : !c.key ? <Text style={[s.hint, { color: C.danger }]}>{a.keyMissing}</Text> : null}
                </View>
                <TitleBadge userId={c.userId} role={c.role} />
                <Unread n={unread[c.convId] ?? 0} />
              </Row>
            ))}
          </View>
        ) : (
          <Text style={s.hint}>{a.noContacts}</Text>
        )}
      </ScrollView>

      <Sheet visible={adding} onClose={() => setAdding(false)} title={a.addContactTitle}>
        {!account.canAddContacts && me?.role !== 'admin' ? (
          // Adding is switched off: only the administrators can still be asked.
          <>
            <Text style={s.hint}>{account.globalContactsBlocked ? a.contactsOffGlobal : a.contactsOffSelf}</Text>
            <Text style={s.hint}>{adminsToOffer(adminList).some((x) => !contacts.some((c) => c.userId === x.userId)) ? a.addAdminHint : a.addAdminNone}</Text>
            {adminsToOffer(adminList)
              .filter((x) => !contacts.some((c) => c.userId === x.userId))
              .map((x) => (
                <Button key={x.userId} title={nameText(x.handle)} kind="plain" busy={busy} onPress={() => void add(x.handle)} />
              ))}
          </>
        ) : (
          <>
            <Text style={s.hint}>{a.addContactHint}</Text>
            <Field label={m.handle} value={handle} maxLength={HANDLE_MAX} onChangeText={(t) => setHandle(sanitizeHandleInput(t))} />
            <Button title={a.addContactSubmit} busy={busy} disabled={!handle} onPress={() => void add(handle)} />
          </>
        )}
        {message ? <Text style={s.hint}>{message}</Text> : null}
        <Button title={a.close} kind="plain" onPress={() => setAdding(false)} />
      </Sheet>

      <Sheet visible={making} onClose={() => setMaking(false)} title={a.newGroup}>
        <Text style={s.hint}>{a.newGroupHint}</Text>
        <Field label={a.groupName} value={group} maxLength={32} onChangeText={setGroup} />
        <Button
          title={a.create}
          disabled={!group.trim()}
          onPress={() => {
            setMaking(false)
            attempt(async () => {
              await createGroup(group.trim())
              setGroup('')
            })
          }}
        />
      </Sheet>
    </View>
  )
}
