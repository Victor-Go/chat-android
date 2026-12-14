/** The shared notebook of a 1:1 chat: one text, edited by one person at a time (protocol 9c). */
import { useEffect, useRef, useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { loadNotebook, NOTE_RENEW_MS, openStored, releaseNoteLock, saveNote, takeNoteLock, type NoteLock, type NoteView } from '../../chat-front/src/chat/notebook'
import { useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { NOTE_MAX } from '../../chat-front/src/chat/validation'
import { touched } from '../app/lock'
import { C, attempt, Button, confirm, Header, Overlay, s, toast } from './kit'

export function Notebook({ conv, chatKey, onClose }: { conv: string; chatKey: Uint8Array; onClose: () => void }) {
  const { a } = useLang()
  const me = useChat((st) => st.me?.userId)
  const event = useChat((st) => st.noteEvent)
  const lockNotice = useChat((st) => st.noteLocks[conv])
  const [note, setNote] = useState<NoteView | null | undefined>(undefined)
  const [lock, setLock] = useState<NoteLock | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const editing = draft !== null
  const editingRef = useRef(editing)
  editingRef.current = editing

  const load = () =>
    attempt(async () => {
      const r = await loadNotebook(chatKey, conv)
      setNote(r.note)
      setLock(r.lock)
    })
  useEffect(load, [conv])
  useEffect(() => {
    if (event?.conv === conv && !editingRef.current) {
      load()
      toast(a.notebook.otherUpdated)
    }
  }, [event?.n])
  useEffect(() => {
    if (lockNotice !== undefined) setLock(lockNotice)
  }, [lockNotice])
  // The lock is a lease: renewed while the text is being edited, given up when this closes.
  useEffect(() => {
    if (!editing) return
    const t = setInterval(() => void takeNoteLock(conv).catch(() => toast(a.notebook.lostLock)), NOTE_RENEW_MS)
    return () => clearInterval(t)
  }, [editing])
  useEffect(
    () => () => {
      if (editingRef.current) void releaseNoteLock(conv)
    },
    [conv],
  )

  const held = lock && lock.holder !== me && lock.expiresAt > Date.now()

  const edit = () =>
    attempt(async () => {
      await takeNoteLock(conv)
      const r = await loadNotebook(chatKey, conv)
      setNote(r.note)
      setDraft(r.note?.text ?? '')
    })
  const stop = () => {
    setDraft(null)
    void releaseNoteLock(conv)
  }
  const save = async (base: number, text: string): Promise<void> => {
    setBusy(true)
    try {
      await saveNote(chatKey, conv, base, text)
      stop()
      load()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict' && typeof e.extra.version === 'number') {
        const version = e.extra.version
        const mine = await confirm({ title: a.notebook.conflictTitle, body: a.notebook.conflictBody, yes: a.notebook.keepMine })
        if (mine) return save(version, text)
        setDraft(await openStored(chatKey, conv, version, String(e.extra.ct)))
        setNote((n) => (n ? { ...n, version } : n))
      } else toast((a.errors as Record<string, string>)[e instanceof ApiError ? e.code : 'internal'] ?? a.errors.internal)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Overlay animationType="slide" onRequestClose={onClose}>
      <View style={s.screen}>
        <Header title={a.notebook.title} back={onClose} />
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {held ? <Text style={s.hint}>{a.notebook.otherEditing}</Text> : null}
          {note === undefined ? <Text style={s.hint}>{a.notebook.loading}</Text> : null}
          {draft !== null ? (
            <>
              <TextInput
                multiline
                value={draft}
                maxLength={NOTE_MAX}
                autoComplete="off"
                importantForAutofill="no"
                onChangeText={(t) => {
                  touched()
                  setDraft(t)
                }}
                placeholderTextColor={C.dim}
                style={[s.input, { minHeight: 200, textAlignVertical: 'top' }]}
              />
              <Text style={s.hint}>{a.charCount([...draft].length, NOTE_MAX)}</Text>
              <Button title={a.notebook.save} busy={busy} onPress={() => void save(note?.version ?? 0, draft)} />
              <Button title={a.notebook.cancel} kind="plain" onPress={stop} />
            </>
          ) : note !== undefined ? (
            <>
              <View style={[s.group, { padding: 12 }]}>
                <Text style={s.rowText} selectable>
                  {note === null ? a.notebook.empty : (note.text ?? a.notebook.unreadable)}
                </Text>
              </View>
              <Button title={a.notebook.edit} disabled={!!held} onPress={edit} />
            </>
          ) : null}
        </ScrollView>
      </View>
    </Overlay>
  )
}
