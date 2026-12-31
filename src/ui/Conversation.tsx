/** One chat: the messages, what can be done with them, and the composer. */
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { FlatList, Image, Pressable, Text, TextInput, View, useWindowDimensions } from 'react-native'
import {
  addFavorite, deleteMessages, fileBytes, fullImageUrl, imageUrl, loadOlder, openConversation, playVoiceMessage, requestViaCard, resendMessage, sendFile, sendImage, sendText, sendVoice, startCall,
} from '../../chat-front/src/chat/client'
import { OFFICIAL_ID } from '../../chat-front/src/chat/avatar'
import { EMOJIS } from '../../chat-front/src/chat/emoji'
import { dayKey } from '../app/dates'
import { clock, date, dayLine } from '../app/dates'
import { isPicture, drawSize } from '../../chat-front/src/chat/image'
import { cleanFileName, FILE_MAX_BYTES } from '../../chat-front/src/chat/attach'
import { formatBytes } from '../../chat-front/src/chat/format'
import { errorOf } from '../../chat-front/src/chat/i18nApp'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { isOwnSite, splitLinks } from '../../chat-front/src/chat/links'
import { applyMention, mentionQuery, suggest } from '../../chat-front/src/chat/mentions'
import { cardStatus, officialText, parseCard } from '../../chat-front/src/chat/official'
import { bigEmojiCount } from '../../chat-front/src/chat/bigEmoji'
import { quoteInto, splitBlocks, splitBold } from '../../chat-front/src/chat/richText'
import { canDelete, DELETE_MAX, deletionOff, moderatesGroup } from '../../chat-front/src/chat/selection'
import { contactLabel, nameText, useChat, type Msg } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { stopVoice, usePlayingVoice } from '../../chat-front/src/chat/voicePlayer'
import { formatDuration } from '../../chat-front/src/chat/voice'
import { foreignKeyboard, stopReminding } from '../app/inputHint'
import { touched } from '../app/lock'
import { useWords } from '../app/words'
import { Browser, Media, onNative, Shell } from '../native'
import { fromStd, toStd } from '../platform/bytes'
import { Avatar, attempt, Button, C, confirm, Header, HeaderButton, Name, Overlay, s, Sheet, TitleBadge, toast, Delivery, SwipeBack, SystemCard } from './kit'
import { record, type Recording } from './recorder'
import { Icon } from './icons'
import { ContactInfo, GroupInfo } from './Details'

const noMessages: Msg[] = []
/** The height of one line of the message box. */
const LINE = 22

/** A stranger's address: warned of first, then left to the phone's browser. */
async function askOut(url: string, a: ReturnType<typeof useLang>['a']) {
  if (await confirm({ title: a.linkTitle, body: `${a.linkWarn}\n\n${url}`, yes: a.linkOpen })) void Shell.openLink(url)
}

/** `color` mixed with `other`, `share` of it being `color` (CSS color-mix; both are #rrggbb). */
function mix(color: string, other: string, share: number): string {
  const at = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16)
  return `#${[1, 3, 5].map((i) => Math.round(at(color, i) * share + at(other, i) * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

/** "> " lines are a box with a bar on its left, tinted from the bubble's own colour, as on the web page. */
function Body({ text, mine, onLink, onPress, onLongPress }: { text: string; mine: boolean; onLink: (url: string) => void; onPress: () => void; onLongPress: () => void }) {
  const color = mine ? C.mineText : C.text
  const big = bigEmojiCount(text)
  // One to three emoji alone are large; the system's font size may enlarge them only so far that three still fit one line of a narrow phone.
  const size = big ? [48, 40, 34][big - 1] : 16
  const line = (block: { text: string }) => (
        <Text style={{ fontSize: size, lineHeight: big ? Math.round(size * 1.25) : undefined, color }} maxFontSizeMultiplier={big ? 1.3 : undefined}>
          {splitBold(block.text).map((piece, j) => (
            <Text key={j} style={piece.bold ? { fontWeight: '700' } : undefined}>
              {splitLinks(piece.text).map((part, k) =>
                part.href ? (
                  <Text key={k} style={{ color: mine ? C.mineText : C.accent, textDecorationLine: 'underline' }} onPress={() => onLink(part.href as string)}>
                    {part.text}
                  </Text>
                ) : (
                  part.text
                ),
              )}
            </Text>
          ))}
        </Text>
  )
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress}>
      {splitBlocks(text).map((block, i) =>
        block.quote ? (
          <View
            key={i}
            style={{
              backgroundColor: mine ? mix(C.mine, '#0b2a52', 0.78) : mix(C.theirs, '#64748b', 0.9),
              borderLeftWidth: 3,
              borderLeftColor: mine ? 'rgba(255,255,255,0.75)' : '#94a3b8',
              borderTopLeftRadius: 3,
              borderBottomLeftRadius: 3,
              borderTopRightRadius: 8,
              borderBottomRightRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 4,
              marginVertical: 3,
            }}
          >
            {line(block)}
          </View>
        ) : block.text ? (
          <View key={i}>{line(block)}</View>
        ) : null,
      )}
    </Pressable>
  )
}

function Picture({ conv, msg, onOpen }: { conv: string; msg: Msg; onOpen: () => void }) {
  const [uri, setUri] = useState<string | null | undefined>(undefined)
  const image = msg.payload?.k === 'image' ? msg.payload.image : null
  const { a } = useLang()
  useEffect(() => {
    let live = true
    void imageUrl(conv, msg).then((u) => live && setUri(u))
    return () => {
      live = false
    }
  }, [conv, msg.id])
  const size = drawSize(image?.w ?? 1, image?.h ?? 1)
  return (
    <Pressable onPress={onOpen} style={{ width: size.w, height: size.h, borderRadius: 8, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {uri ? <Image source={{ uri }} style={{ width: size.w, height: size.h }} /> : <Text style={s.hint}>{uri === null ? a.imageFailed : a.loading}</Text>}
    </Pressable>
  )
}

/** A sent file: its name and size. Nothing is fetched before the tap, which downloads it and asks where to save it. */
function FileCard({ conv, msg }: { conv: string; msg: Msg }) {
  const { a } = useLang()
  const [busy, setBusy] = useState(false)
  if (msg.payload?.k !== 'file') return null
  const { id, name, size } = msg.payload.file
  const color = msg.mine ? C.mineText : C.text
  const save = async () => {
    setBusy(true)
    try {
      const bytes = await fileBytes(conv, msg)
      if (bytes && (await Media.saveFile(name, toStd(bytes)))) toast(a.fileSaved)
    } catch (e) {
      toast(e instanceof ApiError ? errorOf(a, e) : a.fileFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a.fileDownload} disabled={busy || id === ''} onPress={() => void save()} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, width: 220 }}>
      <Icon name="fileText" size={28} color={color} />
      <View style={{ flex: 1 }}>
        <Text style={[s.rowText, { color }]} numberOfLines={2}>{name}</Text>
        <Text style={{ fontSize: 12, color, opacity: 0.7 }}>{busy ? a.loading : formatBytes(size)}</Text>
      </View>
      <Icon name="download" size={20} color={msg.mine ? C.mineAccent : C.accent} />
    </Pressable>
  )
}

function Official({ msg }: { msg: Msg }) {
  const { a, lang } = useLang()
  const skew = useChat((st) => st.clockSkew)
  const [state, setState] = useState<'' | 'busy' | 'asked'>('')
  const said = officialText(a, msg.kind, msg.data)
  const card = msg.kind === 'card' ? parseCard(msg.data) : null
  const status = card ? cardStatus(card, Date.now(), skew) : null
  return (
    <View style={[s.group, { padding: 12, margin: 8, gap: 6, alignItems: 'center' }]}>
      <Avatar userId={OFFICIAL_ID} size={22} />
      {said !== null ? <Text style={s.rowText}>{said}</Text> : null}
      {said === null && !card ? <Text style={s.rowText}>{a.officialUnknown}</Text> : null}
      {card ? (
        <>
          <Text style={s.title}>{a.cardTitle}</Text>
          <Text style={s.rowText}>{a.cardFor(nameText(card.subjectHandle, card.subjectAliased))}</Text>
          <Text style={s.hint}>
            {status === 'active' ? a.cardExpires(date(card.expiresAt, lang)) : status === 'revoked' ? (a.cardRevoked[card.reason] ?? a.cardState.revoked) : a.cardState[status as string]}
          </Text>
          {status === 'active' ? (
            <Button
              title={state === 'asked' ? a.addContactDone : a.cardUse}
              busy={state === 'busy'}
              disabled={state === 'asked'}
              onPress={() => {
                setState('busy')
                requestViaCard(msg, () => undefined).then(
                  () => setState('asked'),
                  (e) => {
                    setState('')
                    toast(errorOf(a, e))
                  },
                )
              }}
            />
          ) : null}
        </>
      ) : null}
      <Text style={s.hint}>{clock(msg.time, lang)}</Text>
    </View>
  )
}

export function Conversation({ conv, under }: { conv: string; /** The page the chat was opened from: shown beneath while the chat slides away. */ under?: ReactNode }) {
  const { a, lang } = useLang()
  const w = useWords()
  const { width, height, fontScale } = useWindowDimensions()
  const contact = useChat((st) => st.contacts.find((c) => c.convId === conv))
  const group = useChat((st) => st.groups.find((g) => g.id === conv))
  const official = useChat((st) => st.official === conv)
  const messages = useChat((st) => st.messages[conv] ?? noMessages)
  const more = useChat((st) => st.olderMore[conv])
  const reads = useChat((st) => st.reads[conv] ?? 0)
  const { me, permissions, account, messageMaxChars, voiceMaxSec, retentionDays, filesOff, msgNumbers } = useChat()
  const playing = usePlayingVoice()
  const [text, setText] = useState(() => useChat.getState().drafts[conv] ?? '')
  const [caret, setCaret] = useState(0)
  // The name of the keyboard in use when it is not one of the phone's own and this account has not said to stop telling.
  const [foreign, setForeign] = useState<string | null>(null)
  const [menu, setMenu] = useState<Msg | null>(null)
  const [picked, setPicked] = useState<number[] | null>(null)
  const [info, setInfo] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [sendingVoice, setSendingVoice] = useState(false)
  // What is open above the input: the row behind "+" (picture, file, voice) or the emoji grid.
  const [tray, setTray] = useState<'add' | 'emoji' | null>(null)
  // Where an emoji goes: the input's selection, or the end of the text while it was never touched.
  const selection = useRef<{ start: number; end: number } | null>(null)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const lastTap = useRef<{ id: string; t: number } | null>(null)
  const recordingRef = useRef<Recording | null>(null)
  recordingRef.current = recording

  useEffect(
    () => () => {
      recordingRef.current?.cancel()
      stopVoice()
    },
    [conv],
  )
  useEffect(() => {
    if (!recording) return
    const t = setInterval(() => {
      setSeconds(Math.floor(recording.elapsedMs() / 1000))
      if (recording.elapsedMs() >= voiceMaxSec * 1000) void finishRecording(recording)
    }, 250)
    return () => clearInterval(t)
  }, [recording])

  // A step from one of our own pages to a stranger's address comes back here.
  useEffect(() => onNative<string>('chatBrowserOut', (url) => void askOut(url, a)), [a])

  const moderator = moderatesGroup(group, me?.userId ?? '', permissions)
  const noDelete = deletionOff(group, me)
  const muted = !!group && !moderator && me?.role !== 'admin' && (group.muted || group.mutedUsers?.includes(me?.userId ?? ''))
  const cannotWrite = official || !!contact?.deleted || (!!contact && !contact.key) || muted
  const list = useMemo(() => [...messages].reverse(), [messages])
  const names = useMemo(() => new Map((group?.members ?? []).map((g) => [g.userId, g])), [group])
  const title = official ? a.officialTitle : group ? group.name : contact ? contactLabel(contact) : ''

  const typed = (value: string) => {
    touched()
    const next = value.slice(0, messageMaxChars)
    setText(next)
    useChat.setState((st) => ({ drafts: { ...st.drafts, [conv]: next } }))
  }
  // The keyboard neither opens nor closes; Android keeps the cursor's distance from the end, so it lands after the emoji.
  const insertEmoji = (emoji: string) => {
    const start = Math.min(selection.current?.start ?? text.length, text.length)
    const end = Math.min(selection.current?.end ?? text.length, text.length)
    const next = text.slice(0, start) + emoji + text.slice(end)
    if (Array.from(next).length > messageMaxChars) return
    selection.current = { start: start + emoji.length, end: start + emoji.length }
    setCaret(start + emoji.length)
    typed(next)
  }
  const send = () => {
    const body = text
    if (!body.trim()) return
    typed('')
    attempt(() => sendText(conv, body))
  }
  const openLink = (url: string) => {
    // Our own sites open at once and inside the app, so that coming back asks for no code.
    if (isOwnSite(url)) Browser.open(url, C.card, C.text, a.close)
    else void askOut(url, a)
  }
  const pick = async () => {
    const file = await Media.pick()
    if (!file) return
    if (!isPicture(file)) return toast(a.imageUnreadable)
    if (await confirm({ title: a.imageConfirmTitle, yes: a.imageConfirmSend })) attempt(() => sendImage(conv, file as unknown as Blob))
    else Media.release()
  }
  const pickFile = async () => {
    let file: Awaited<ReturnType<typeof Media.pickFile>>
    try {
      file = await Media.pickFile(FILE_MAX_BYTES)
    } catch {
      return toast(a.fileUnreadable)
    }
    if (!file) return
    // A picture goes as a picture message, as from the picture button.
    if (file.picture) {
      if (await confirm({ title: a.imageConfirmTitle, body: cleanFileName(file.name), yes: a.imageConfirmSend })) attempt(() => sendImage(conv, file as unknown as Blob))
      else Media.release()
      return
    }
    if (file.data === undefined) return toast(a.fileTooBig)
    if (file.size === 0) return toast(a.fileEmpty)
    const { name, data } = file
    if (await confirm({ title: a.fileConfirmTitle, body: `${cleanFileName(name)} · ${formatBytes(file.size)}`, yes: a.imageConfirmSend })) attempt(() => sendFile(conv, name, fromStd(data)))
  }
  async function finishRecording(r: Recording) {
    setRecording(null)
    setSendingVoice(true)
    try {
      const { mp3, ms } = await r.finish()
      if (ms < 500) return toast(a.voiceTooShort)
      await sendVoice(conv, mp3, ms)
    } catch (e) {
      toast(errorOf(a, e))
    } finally {
      setSendingVoice(false)
    }
  }
  const startRecording = async () => {
    stopVoice()
    const r = await record(voiceMaxSec)
    if (!r) return toast(a.voiceDenied)
    setSeconds(0)
    setRecording(r)
  }

  const remove = async (seqs: number[]) => {
    if (!(await confirm({ title: a.deleteTitle, body: `${a.deleteBody(seqs.length)}\n${a.deleteWarn}`, yes: a.deleteConfirm, danger: true }))) return
    setPicked(null)
    attempt(() => deleteMessages(conv, seqs))
  }
  const toggle = (msg: Msg) => setPicked((p) => (!p ? p : p.includes(msg.seq) ? p.filter((x) => x !== msg.seq) : p.length < DELETE_MAX ? [...p, msg.seq] : p))

  const hold = (msg: Msg) => (picked ? toggle(msg) : setMenu(msg))
  const press = (msg: Msg) => (picked ? toggle(msg) : msg.status === 'failed' ? attempt(() => resendMessage(conv, msg.id)) : undefined)
  const quote = (message: string) => {
    const next = quoteInto(text, message)
    if (next === null) return
    typed(next)
    // After the menu has gone: while it is closing, it still holds the focus.
    setTimeout(() => {
      input.current?.focus()
      input.current?.setSelection(next.length, next.length)
    }, 350)
  }
  // Two taps on a message's text quote it, as a double click or double tap does on the web page.
  const tapText = (msg: Msg, message: string) => {
    if (picked || msg.status === 'failed' || cannotWrite || recording) return press(msg)
    const now = Date.now()
    const last = lastTap.current
    if (!last || last.id !== msg.id || now - last.t > 350) {
      lastTap.current = { id: msg.id, t: now }
      return
    }
    lastTap.current = null
    quote(message)
  }

  const bubble = (msg: Msg) => {
    const p = msg.payload
    if (msg.deleted) return <Text style={s.hint}>{a.messageDeleted}</Text>
    if (!p) return <Text style={s.hint}>{msg.lost === 'destroyed' ? a.undecryptable : a.unverified}</Text>
    if (p.k === 'text') return <Body text={p.text} mine={msg.mine} onLink={openLink} onPress={() => tapText(msg, p.text)} onLongPress={() => hold(msg)} />
    if (p.k === 'voice') {
      const on = playing?.includes(msg.id)
      return (
        <Pressable onPress={() => (on ? stopVoice() : attempt(() => playVoiceMessage(conv, msg)))} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 130 }}>
          <Icon name={on ? 'pause' : 'play'} size={18} color={msg.mine ? C.mineAccent : C.accent} />
          <Text style={[s.rowText, msg.mine && { color: C.mineText }]}>{a.voiceShort} {formatDuration(p.voice.ms)}</Text>
        </Pressable>
      )
    }
    if (p.k === 'image') return <Picture conv={conv} msg={msg} onOpen={() => void fullImageUrl(conv, msg).then((u) => (u ? setViewing(u) : toast(a.imageFailed)))} />
    if (p.k === 'file') return <FileCard conv={conv} msg={msg} />
    const c = p.call
    const label =
      c.outcome === 'answered' ? a.callRecord.answered(formatDuration(c.sec * 1000)) : c.outcome === 'noanswer' ? (msg.mine ? a.callRecord.noAnswer : a.callRecord.missed) : c.outcome === 'cancelled' ? (msg.mine ? a.callRecord.cancelled : a.callRecord.missed) : c.outcome === 'declined' ? (msg.mine ? a.callRecord.declinedByThem : a.callRecord.declinedByMe) : a.callRecord.failed
    const missed = !msg.mine && (c.outcome === 'noanswer' || c.outcome === 'cancelled')
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={c.outcome === 'answered' ? 'phone' : missed ? 'phoneMissed' : 'phoneOff'} size={18} color={missed ? C.danger : msg.mine ? C.mineText : C.text} />
        <Text style={[s.rowText, msg.mine && { color: C.mineText }, missed && { color: C.danger }]}>{label}</Text>
      </View>
    )
  }

  /** Who wrote it, as a card without a text names them. */
  const sender = (msg: Msg): string => {
    if (msg.mine) return me ? nameText(me.handle) : ''
    const who = names.get(msg.senderId) ?? contact
    return who ? nameText(who.handle, who.aliased) : ''
  }

  const item = ({ item: msg, index }: { item: Msg; index: number }) => {
    const older = list[index + 1]
    const day = !older || dayKey(older.time) !== dayKey(msg.time)
    const member = names.get(msg.senderId)
    const chosen = picked?.includes(msg.seq)
    return (
      <View>
        {day ? <Text style={[s.hint, { textAlign: 'center', marginVertical: 8 }]}>{dayLine(msg.time, Date.now(), lang, { today: a.today, yesterday: a.yesterday })}</Text> : null}
        {msg.deleted || (!msg.kind && !msg.payload) ? (
          <SystemCard
            icon={msg.deleted ? 'trash2' : msg.lost === 'destroyed' ? 'shieldOff' : 'shieldAlert'}
            warn={!msg.deleted && msg.lost !== 'destroyed'}
            plain={msg.deleted}
            title={msg.deleted ? a.messageDeleted : msg.lost === 'destroyed' ? a.undecryptable : a.unverified}
            detail={`${msgNumbers && msg.seq > 0 ? `#${msg.seq} · ` : ''}${sender(msg)} · ${clock(msg.time, lang)}`}
          />
        ) : msg.kind ? (
          <Official msg={msg} />
        ) : (
          <Pressable
            onPress={() => press(msg)}
            onLongPress={() => hold(msg)}
            style={{ flexDirection: 'row', justifyContent: msg.mine ? 'flex-end' : 'flex-start', paddingHorizontal: 10, paddingVertical: 3, backgroundColor: chosen ? C.line : 'transparent', gap: 6 }}
          >
            {!msg.mine ? <Avatar userId={msg.senderId} size={32} role={msg.role} /> : null}
            <View style={{ maxWidth: width * 0.7 }}>
              {group && !msg.mine ? (
                <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                  <Text style={s.hint}>{member ? contactLabel({ ...member, nick: useChat.getState().contacts.find((c) => c.userId === msg.senderId)?.nick }) : ''}</Text>
                  <TitleBadge userId={msg.senderId} role={msg.role} />
                </View>
              ) : null}
              <View style={{ backgroundColor: msg.mine ? C.mine : C.theirs, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 7 }}>{bubble(msg)}</View>
              {/* As on the web page: words while it is going or has failed, then a tick (sent) or an eye (read). */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, justifyContent: msg.mine ? 'flex-end' : 'flex-start' }}>
                {msg.mine && !msg.deleted && (msg.status === 'sending' || msg.status === 'failed') ? (
                  <Text style={[s.hint, { fontSize: 11 }, msg.status === 'failed' && { color: C.danger }]}>{msg.status === 'sending' ? a.sending : `${a.failed} · ${a.resend}`}</Text>
                ) : null}
                {msgNumbers && msg.seq > 0 ? <Text style={[s.hint, { fontSize: 11, fontWeight: '700' }]}>#{msg.seq}</Text> : null}
                <Text style={[s.hint, { fontSize: 11 }]}>{clock(msg.time, lang)}</Text>
                {msg.mine && !msg.deleted && msg.status === 'sent' ? (
                  <Delivery read={!!contact && reads >= msg.seq} label={contact && reads >= msg.seq ? a.readLabel : a.sentLabel} />
                ) : null}
              </View>
            </View>
            {msg.mine ? <Avatar userId={msg.senderId} size={32} role={msg.role} /> : null}
          </Pressable>
        )}
      </View>
    )
  }

  const query = group ? mentionQuery(text, caret) : null
  // What is offered, and written into the message, is the name the people in the group see: the code name when there is one. An
  // administrator knows the real handle too, and must not put it where members read it.
  const suggestions = query ? suggest((group?.members ?? []).filter((g) => g.userId !== me?.userId).map((g) => g.alias ?? g.handle), query.query) : []

  const exitPicked = () => setPicked(null)
  const leave = () => void openConversation(null)
  return (
    <SwipeBack onBack={picked ? exitPicked : leave} instant={!!picked} under={under}>
    <View style={s.screen}>
      {picked ? (
        <Header title={a.selectedCount(picked.length)} back={exitPicked}>
          <HeaderButton title={a.deleteSelected} danger onPress={() => picked.length && void remove(picked)} />
        </Header>
      ) : (
        <Header
          backIcon="arrowLeft"
          back={leave}
          title={
            <Pressable onPress={() => (contact || group) && setInfo(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar userId={official ? OFFICIAL_ID : (contact?.userId ?? group?.id ?? conv)} size={36} role={contact?.role} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ flexShrink: 1 }}>
                    <Name text={title} style={s.title} />
                  </View>
                  {contact ? <TitleBadge userId={contact.userId} role={contact.role} /> : null}
                </View>
                <Text style={[s.hint, { fontSize: 12 }]} numberOfLines={1}>{official ? a.officialNote : group ? a.memberCount(group.members.length) : a.encryptedNote}</Text>
              </View>
            </Pressable>
          }
        >
          {contact && !contact.deleted && contact.key && account.canCall ? <HeaderButton title={a.call.start} icon="phone" onPress={() => attempt(() => startCall(contact.userId))} /> : null}
          {contact || group ? <HeaderButton title={contact ? a.contactInfo : a.groupInfo} icon="info" onPress={() => setInfo(true)} /> : null}
        </Header>
      )}
      <FlatList
        inverted
        data={list}
        renderItem={item}
        keyExtractor={(x) => `${x.senderId}.${x.id}.${x.seq}`}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={
          <View style={{ padding: 10 }}>
            {more ? <Button title={a.loadOlder} kind="plain" onPress={() => attempt(() => loadOlder(conv))} /> : null}
            <Text style={[s.hint, { textAlign: 'center' }]}>{official ? a.officialNote : a.retentionTop(retentionDays)}</Text>
            {msgNumbers ? <Text style={[s.hint, { textAlign: 'center' }]} selectable>ID {conv}</Text> : null}
          </View>
        }
      />
      {suggestions.length && query ? (
        <View style={s.group}>
          {suggestions.map((handle) => (
            <Pressable key={handle} style={s.row} onPress={() => typed(applyMention(text, caret, query.start, handle).text)}>
              <Text style={s.rowText}>@{handle}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {cannotWrite ? (
        <Text style={[s.hint, { textAlign: 'center', padding: 14 }]}>
          {official ? a.officialReadonly : contact?.deleted ? a.contactDeleted : muted ? (group?.muted ? a.mutedAllNote : a.mutedNote) : a.keyMissingHint}
        </Text>
      ) : recording ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, backgroundColor: C.card }}>
          <Button title={a.voiceCancel} kind="plain" onPress={() => { recording.cancel(); setRecording(null) }} />
          <Text style={{ flex: 1, textAlign: 'center', color: C.danger }}>● {a.voiceRecording} {formatDuration(seconds * 1000)}</Text>
          <Button title={a.send} onPress={() => void finishRecording(recording)} />
        </View>
      ) : (
        <>
        {foreign && me ? (
          <View style={{ padding: 10, gap: 4, backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line }}>
            <Text style={{ color: C.danger, fontSize: 13 }}>{w.imeWarn}</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Button title={a.close} kind="plain" onPress={() => setForeign(null)} />
              <Button title={w.imeNever} kind="plain" onPress={() => { void stopReminding(me.userId, foreign); setForeign(null) }} />
            </View>
          </View>
        ) : null}
        {tray === 'emoji' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 6, backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line }}>
            {EMOJIS.map((emoji) => (
              <Pressable key={emoji} accessibilityRole="button" onPress={() => insertEmoji(emoji)} style={{ width: `${100 / 8}%`, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 24 }}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {tray === 'add' && !filesOff ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 8, backgroundColor: C.card, borderTopWidth: 1, borderColor: C.line }}>
            {(
              [
                ['image', a.imageShort, a.imagePick, pick],
                ['paperclip', a.fileShort, a.filePick, pickFile],
                ['mic', a.voiceShort, a.voiceRecord, startRecording],
              ] as const
            ).map(([icon, label, hint, run]) => (
              <Pressable key={icon} accessibilityRole="button" accessibilityLabel={hint} onPress={() => { setTray(null); void run() }} style={{ alignItems: 'center', gap: 6, paddingVertical: 8, minWidth: 80 }}>
                <Icon name={icon} size={26} color={C.accent} />
                <Text style={{ fontSize: 13, color: C.text }}>{label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, padding: 8, backgroundColor: C.card }}>
          <TextInput
            ref={input}
            value={text}
            onChangeText={typed}
            onFocus={() => {
              // What is typed here is a conversation: the keyboard is asked not to learn from it, and the person is told if it is not the phone's own.
              Shell.privateInput()
              if (me) void foreignKeyboard(me.userId).then(setForeign)
            }}
            onPressIn={() => setTray(null)}
            onSelectionChange={(e) => {
              selection.current = e.nativeEvent.selection
              setCaret(e.nativeEvent.selection.end)
            }}
            placeholder={a.placeholder}
            placeholderTextColor={C.dim}
            multiline
            autoComplete="off"
            importantForAutofill="no"
            // Grows with the text up to three lines (and the padding and border around them), then scrolls.
            style={[s.input, { flex: 1, lineHeight: LINE, maxHeight: 3 * LINE * fontScale + 22, backgroundColor: C.bg }]}
          />
          <HeaderButton title={a.emoji} icon="smile" onPress={() => setTray((v) => (v === 'emoji' ? null : 'emoji'))} />
          {!filesOff && (sendingVoice || !text) ? (sendingVoice ? <HeaderButton title="…" onPress={() => undefined} /> : <HeaderButton title={a.more} icon="plus" onPress={() => setTray((v) => (v === 'add' ? null : 'add'))} />) : null}
          <HeaderButton title={a.send} icon="send" onPress={send} />
        </View>
        </>
      )}

      <Sheet visible={!!menu} onClose={() => setMenu(null)}>
        {menu?.payload?.k === 'text' && !menu.deleted ? (
          <Button title={w.copy} kind="plain" onPress={() => { Shell.copy((menu.payload as { text: string }).text); setMenu(null); toast(w.copied) }} />
        ) : null}
        {menu?.payload?.k === 'text' && !menu.deleted && !cannotWrite ? (
          <Button
            title={w.quote}
            kind="plain"
            onPress={() => {
              setMenu(null)
              quote((menu.payload as { text: string }).text)
            }}
          />
        ) : null}
        {menu?.payload && menu.payload.k !== 'call' && !menu.deleted && menu.status === 'sent' ? (
          <Button
            title={a.favorite}
            kind="plain"
            onPress={() => {
              const msg = menu
              setMenu(null)
              const from = msg.mine ? (me?.handle ?? '') : (names.get(msg.senderId)?.handle ?? contact?.handle ?? '')
              attempt(() => addFavorite(conv, msg, from))
            }}
          />
        ) : null}
        {menu && canDelete(menu, moderator, noDelete) ? (
          <>
            <Button title={a.deleteConfirm} kind="plain" onPress={() => { const seq = menu.seq; setMenu(null); void remove([seq]) }} />
            <Button title={w.selectMany} kind="plain" onPress={() => { setPicked([menu.seq]); setMenu(null) }} />
          </>
        ) : null}
        <Button title={a.cancel} kind="plain" onPress={() => setMenu(null)} />
      </Sheet>

      {viewing ? <Overlay color="#000" onRequestClose={() => setViewing(null)}>
        <Pressable style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center' }} onPress={() => setViewing(null)}>
          <Image source={{ uri: viewing }} resizeMode="contain" style={{ width, height }} />
        </Pressable>
      </Overlay> : null}

      {info && contact ? <ContactInfo userId={contact.userId} onClose={() => setInfo(false)} /> : null}
      {info && group ? <GroupInfo gid={group.id} onClose={() => setInfo(false)} /> : null}
    </View>
    </SwipeBack>
  )
}
