/**
 * Management, with the same pages as the web page (those about the server and the destructive ones are in ManagePages.tsx) and the same
 * lock: after five minutes without a management action, and in a session opened with the unlock code, the password is asked for first.
 */
import { useCallback, useEffect, useState } from 'react'
import { BackHandler, ScrollView, Switch, Text, View } from 'react-native'
import { ADMIN_LOCK_MS, lockAdmin, markAdminAction, unlockedNow, useAdminLock } from '../../chat-front/src/chat/adminLock'
import { adminDeleteUser, adminSetAlias, rawApi, unlockAdmin, type Progress } from '../../chat-front/src/chat/client'
import { formatBytes } from '../../chat-front/src/chat/format'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { signInClient, signInDevice, signInKey, signInMore, type SignIn } from '../../chat-front/src/chat/signIns'
import { useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { HANDLE_MAX, sanitizeHandleInput } from '../../chat-front/src/chat/validation'
import { Shell } from '../native'
import { useWords } from '../app/words'
import type { IconName } from './icons'
import { Avatar, Button, confirm, errorText, Field, Header, MenuRow, Name, Row, s, Sheet, SwipeBack, Tag, TitleBadge, toast } from './kit'
import { AuditPage, AwsPage, EpochsPage, JobsPage, Pager, ReadsPage, RejectedPage, StatusPage, TestPage, when, WipeAllPage, WipeFavoritesPage, WipeMessagesPage, WritesPage, type PageProps, type Run } from './ManagePages'

/** Opening a record shows the rest of it and the user agent as it was sent. */
function SignInRow({ record }: { record: SignIn }) {
  const [open, setOpen] = useState(false)
  return (
    <Row onPress={() => setOpen((v) => !v)}>
      <View style={{ flex: 1 }}>
        <Text style={s.rowText}>{record.ip}</Text>
        <Text style={s.hint}>{when(record.at)}</Text>
        <Text style={s.hint}>{signInDevice(record)}</Text>
        <Text style={s.hint}>{signInClient(record)}</Text>
        {open ? <Text style={s.hint}>{signInMore(record)}</Text> : null}
        {open ? <Text style={s.hint} selectable>{record.ua || '–'}</Text> : null}
      </View>
    </Row>
  )
}

interface AdminUser {
  userId: string
  handle: string
  role: string
  alias?: string
  createdAt: number
  lastLoginAt: number
  loginCount: number
  failedCount: number
  suspended: boolean
  duressLocked?: boolean
  messageCount?: number
  messageLimit?: number | null
  fileBytes?: number
  contactsBlocked: boolean
  canCall: boolean
  canConference: boolean
  ips: SignIn[]
  /** The latest unlock with a code; absent when there has been none. */
  lastUnlock?: SignIn
  actions?: Record<'resetFailures' | 'logout' | 'suspend' | 'contactsBlocked' | 'canCall' | 'canConference' | 'alias' | 'delete', boolean>
}

/** Runs a management request. A "locked" answer puts management back behind the lock. */
function useRun(): Run {
  return useCallback(<T,>(request: () => Promise<T>, done: (r: T) => void) => {
    request().then(
      (r) => {
        markAdminAction()
        done(r)
      },
      (e) => {
        if (e instanceof ApiError && e.code === 'stepup_required') lockAdmin()
        else toast(errorText(e))
      },
    )
  }, [])
}

function LockScreen() {
  const { m, a } = useLang()
  const [password, setPassword] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    if (!password || busy) return
    setBusy(true)
    setError(null)
    unlockAdmin(password, setProgress)
      .then(unlockedNow, (e) => setError(e instanceof ApiError && e.code === 'unauthorized' ? a.manage.unlockWrong : errorText(e)))
      .finally(() => {
        setBusy(false)
        setProgress(null)
      })
  }
  const step = progress ? { derive: m.stepDerive, pow: m.stepPow, server: m.stepServer, submit: m.stepSubmit, create: m.stepCreate, vault: m.stepVault }[progress.step] : ''
  return (
    <>
      <Text style={s.section}>{a.manage.locked}</Text>
      <Field keyboard label={m.password} value={password} secureTextEntry onChangeText={(v) => { setError(null); setPassword(v) }} onSubmitEditing={submit} />
      <Text style={s.hint}>{a.manage.lockedHint}</Text>
      {step ? <Text style={s.hint}>{step}{progress?.fraction !== undefined ? ` ${Math.round(progress.fraction * 100)}%` : ''}</Text> : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title={busy ? a.working : a.manage.unlock} busy={busy} disabled={!password} onPress={submit} />
    </>
  )
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowText, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} />
    </View>
  )
}

function Users({ run }: PageProps) {
  const { a } = useLang()
  const w = useWords()
  const [q, setQ] = useState('')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [chosen, setChosen] = useState<string | null>(null)
  const [alias, setAlias] = useState('')
  const [subject, setSubject] = useState('')
  const canCard = useChat((st) => st.permissions.includes('cards'))
  const user = users.find((u) => u.userId === chosen)
  const load = useCallback(() => {
    run(
      () => rawApi().get<{ users: AdminUser[]; total: number }>(`/admin/users?q=${encodeURIComponent(q)}&offset=${page * 20}&limit=20`),
      (r) => {
        setUsers(r.users)
        setTotal(r.total)
      },
    )
  }, [q, page, run])
  useEffect(load, [load])
  const act = (request: () => Promise<unknown>) => run(request, load)
  const post = (path: string, body?: unknown) => act(() => rawApi().post(`/admin/users/${chosen}/${path}`, body))
  return (
    <>
      <Field value={q} placeholder={a.manage.search} onChangeText={(t) => { setPage(0); setQ(sanitizeHandleInput(t)) }} />
      <View style={s.group}>
        {users.map((u) => (
          <Row key={u.userId} onPress={() => { setAlias(u.alias ?? ''); setChosen(u.userId) }}>
            <Avatar userId={u.userId} role={u.role} />
            <View style={{ flex: 1 }}>
              <Name text={`@${u.handle}${u.alias ? ` [${u.alias}]` : ''}`} />
              <Text style={s.hint}>{a.manage.lastLogin}: {when(u.lastLoginAt)}</Text>
            </View>
            {u.duressLocked ? <Tag text={a.manage.duressTag} /> : u.suspended ? <Tag text={a.manage.suspendedState} /> : null}
            <TitleBadge userId={u.userId} role={u.role} />
          </Row>
        ))}
      </View>
      <Pager page={page} total={total} onChange={setPage} />
      <Sheet visible={!!user} onClose={() => setChosen(null)} title={user ? `@${user.handle}` : ''}>
        {user ? (
          <>
            <Text style={s.hint}>{a.manage.registeredAt} {when(user.createdAt)} · {a.manage.logins} {user.loginCount} · {a.manage.failures} {user.failedCount}</Text>
            <Text style={s.hint}>{a.manage.state}: {user.duressLocked ? a.manage.duressTag : user.suspended ? a.manage.suspendedState : a.manage.activeState}</Text>
            {user.messageCount !== undefined ? <Text style={s.hint}>{a.manage.messageCountMonth}: {a.usageValue(user.messageCount, user.messageLimit ?? null)}</Text> : null}
            <Text style={s.hint}>{a.manage.fileBytesMonth}: {formatBytes(user.fileBytes ?? 0)}</Text>
            <Text style={s.hint}>{a.manage.lastUnlock}</Text>
            <View style={s.group}>
              {user.lastUnlock ? <SignInRow key={`${user.userId}\nunlock\n${signInKey(user.lastUnlock)}`} record={user.lastUnlock} /> : <Text style={s.hint}>–</Text>}
            </View>
            <Text style={s.hint}>{a.manage.ips}</Text>
            <View style={s.group}>
              {user.ips.length === 0 ? <Text style={s.hint}>–</Text> : null}
              {user.ips.map((i) => <SignInRow key={`${user.userId}\n${signInKey(i)}`} record={i} />)}
            </View>
            {user.duressLocked ? <Text style={s.error}>{a.manage.duressNote}</Text> : null}
            {user.actions?.contactsBlocked ? <Toggle label={a.manage.contactsBlocked} value={user.contactsBlocked} onChange={(v) => post('contacts-blocked', { blocked: v })} /> : null}
            {user.actions?.canCall ? <Toggle label={a.manage.canCall} value={user.canCall} onChange={(v) => post('can-call', { allowed: v })} /> : null}
            {user.actions?.canConference ? <Toggle label={a.manage.canConference} value={user.canConference} onChange={(v) => post('can-conference', { allowed: v })} /> : null}
            {user.actions?.alias ? (
              <>
                <Field label={a.aliasLabel} value={alias} maxLength={HANDLE_MAX} onChangeText={(t) => setAlias(sanitizeHandleInput(t))} />
                <Button title={a.aliasSave} kind="plain" onPress={() => act(() => adminSetAlias(user.userId, alias))} />
              </>
            ) : null}
            {canCard && user.role !== 'admin' ? (
              <>
                <Field label={a.manage.sendCardFind} value={subject} maxLength={HANDLE_MAX} onChangeText={(t) => setSubject(sanitizeHandleInput(t))} />
                <Button
                  title={a.manage.sendCard}
                  kind="plain"
                  disabled={!subject}
                  onPress={() =>
                    run(
                      async () => rawApi().post('/admin/cards', { recipientId: user.userId, subjectId: await findId(subject), expiresInDays: 3 }),
                      () => {
                        toast(a.manage.sendCardDone(user.handle, subject))
                        setSubject('')
                      },
                    )
                  }
                />
              </>
            ) : null}
            {user.actions?.resetFailures ? <Button title={a.manage.resetFailures} kind="plain" onPress={() => post('reset-failures')} /> : null}
            {user.actions?.logout ? <Button title={a.manage.forceLogout} kind="plain" onPress={() => post('logout')} /> : null}
            {user.actions?.suspend ? <Button title={user.suspended ? a.manage.unsuspend : a.manage.suspend} kind="plain" onPress={() => post('suspend', { suspended: !user.suspended })} /> : null}
            {user.actions?.delete ? (
              <Button
                title={a.manage.delete}
                kind="danger"
                onPress={async () => {
                  const u = user
                  setChosen(null)
                  if (await confirm({ title: a.manage.confirmDelete(u.handle), type: u.handle, danger: true, yes: a.manage.delete })) act(() => adminDeleteUser(u.userId, u.handle))
                }}
              />
            ) : null}
          </>
        ) : null}
      </Sheet>
    </>
  )
}

interface Invite {
  id: string
  note: string
  createdAt: number
  expiresAt: number
  code?: string
  adminInvite?: boolean
  revocable?: boolean
  uses?: { userId: string; handle: string; at: number }[]
}

function Invites({ run }: PageProps) {
  const { a } = useLang()
  const [list, setList] = useState<Invite[]>([])
  const [note, setNote] = useState('')
  const [days, setDays] = useState('7')
  const [blocked, setBlocked] = useState(false)
  const load = useCallback(() => run(() => rawApi().get<{ invites: Invite[] }>('/admin/invites'), (r) => setList(r.invites.slice().sort((x, y) => y.createdAt - x.createdAt))), [run])
  useEffect(load, [load])
  const create = () =>
    run(
      () => rawApi().post('/admin/invites', { note, expiresInDays: Math.min(30, Math.max(1, Number(days) || 7)), contactsBlocked: blocked }),
      () => {
        setNote('')
        load()
      },
    )
  return (
    <>
      <Field label={a.manage.note} value={note} maxLength={80} onChangeText={setNote} />
      <Field label={a.manage.expiresInDays} value={days} keyboardType="number-pad" maxLength={2} onChangeText={setDays} />
      <Toggle label={a.manage.inviteContactsBlocked} value={blocked} onChange={setBlocked} />
      <Button title={a.manage.createInvite} onPress={create} />
      <View style={s.group}>
        {list.map((i) => (
          <View key={i.id} style={[s.row, { flexWrap: 'wrap' }]}>
            <View style={{ flex: 1 }}>
              <Text style={s.rowText} selectable>{i.code ?? (i.uses?.length ? `${a.manage.uses}: ${i.uses.map((u) => `@${u.handle}`).join(' ')}` : a.manage.revoked)}</Text>
              <Text style={s.hint}>{i.note} {a.manage.expires} {i.uses?.length ? '—' : when(i.expiresAt)}</Text>
            </View>
            {i.code && !i.adminInvite ? <Button title={a.manage.copy} kind="plain" onPress={() => { Shell.copy(i.code as string); toast(a.manage.copied) }} /> : null}
            {i.revocable !== false && !i.adminInvite ? <Button title={a.manage.revoke} kind="plain" onPress={() => run(() => rawApi().post(`/admin/invites/${i.id}/revoke`), load)} /> : null}
          </View>
        ))}
      </View>
    </>
  )
}

type Config = Record<string, boolean | number>
const toggles = ['inviteRequired', 'registrationOpen', 'fileEnabled', 'globalContactsBlocked'] as const
const numbers = ['groupMax', 'retentionDays', 'favoriteMax', 'fileMonthlyMB'] as const

function Settings({ run, go }: PageProps) {
  const canWipeAll = useChat((st) => st.permissions.includes('wipe_all'))
  const { a } = useLang()
  const [cfg, setCfg] = useState<Config | null>(null)
  useEffect(() => run(() => rawApi().get<Config>('/admin/config'), setCfg), [run])
  const put = (patch: Config) =>
    run(
      () => rawApi().put<Config>('/admin/config', { ...cfg, ...patch }),
      (r) => {
        setCfg(r)
        toast(a.manage.configSaved)
      },
    )
  if (!cfg) return null
  return (
    <>
      <View style={s.group}>
        {toggles.map((k) => <Toggle key={k} label={a.manage[k]} value={!!cfg[k]} onChange={(v) => put({ [k]: v })} />)}
      </View>
      {numbers.map((k) => (
        <Field
          key={`${k}-${cfg[k]}`}
          label={a.manage[k]}
          defaultValue={String(cfg[k])}
          keyboardType="number-pad"
          maxLength={4}
          onEndEditing={(e) => {
            const n = Number(e.nativeEvent.text)
            if (Number.isInteger(n) && n !== cfg[k]) put({ [k]: n })
          }}
        />
      ))}
      {canWipeAll ? <Button title={a.manage.wipeAll} kind="danger" onPress={() => go('config/wipe-all')} /> : null}
    </>
  )
}

function Starter({ run }: PageProps) {
  const { a } = useLang()
  const [starter, setStarter] = useState('')
  const [current, setCurrent] = useState('')
  useEffect(() => run(() => rawApi().get<{ handle: string }>('/admin/starter'), (r) => setCurrent(r.handle ?? '')), [run])
  return (
    <>
      <Text style={s.section}>{a.manage.starter}: @{current}</Text>
      <Text style={s.hint}>{a.manage.starterHint}</Text>
      <Field label={a.manage.starterHandle} value={starter} maxLength={HANDLE_MAX} onChangeText={(t) => setStarter(sanitizeHandleInput(t))} />
      <Button title={a.manage.starterSave} onPress={() => run(() => rawApi().put('/admin/starter', { handle: starter }), () => { setCurrent(starter); setStarter('') })} />
    </>
  )
}

interface Card {
  id: string
  recipientHandle: string
  subjectHandle: string
  expiresAt: number
}

/** The user with exactly this handle, found through the administrator's search (the card requests take ids). */
async function findId(handle: string): Promise<string> {
  const r = await rawApi().get<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(handle)}&offset=0&limit=20`)
  const user = r.users.find((u) => u.handle.toLowerCase() === handle.toLowerCase())
  if (!user) throw new ApiError(404, 'not_found')
  return user.userId
}

function Cards({ run }: PageProps) {
  const { a } = useLang()
  const [list, setList] = useState<Card[]>([])
  const [recipient, setRecipient] = useState('')
  const [subject, setSubject] = useState('')
  const [days, setDays] = useState('3')
  const load = useCallback(() => run(() => rawApi().get<{ cards: Card[] }>('/admin/cards?offset=0&limit=50'), (r) => setList(r.cards)), [run])
  useEffect(load, [load])
  const issue = () =>
    run(
      async () => rawApi().post('/admin/cards', { recipientId: await findId(recipient), subjectId: await findId(subject), expiresInDays: Math.min(30, Math.max(1, Number(days) || 3)) }),
      () => {
        setRecipient('')
        setSubject('')
        load()
      },
    )
  return (
    <>
      <Text style={s.hint}>{a.manage.cardsNote}</Text>
      <Field label={a.manage.cardRecipient} value={recipient} onChangeText={(t) => setRecipient(sanitizeHandleInput(t))} />
      <Field label={a.manage.cardSubject} value={subject} onChangeText={(t) => setSubject(sanitizeHandleInput(t))} />
      <Field label={a.manage.expiresInDays} value={days} keyboardType="number-pad" maxLength={2} onChangeText={setDays} />
      <Button title={a.manage.issueCard} disabled={!recipient || !subject} onPress={issue} />
      <View style={s.group}>
        {list.map((c) => (
          <View key={c.id} style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.rowText}>{a.manage.cardLine(c.subjectHandle, c.recipientHandle)}</Text>
              <Text style={s.hint}>{a.manage.expires} {when(c.expiresAt)}</Text>
            </View>
            <Button title={a.manage.revoke} kind="plain" onPress={() => run(() => rawApi().post(`/admin/cards/${c.id}/revoke`), load)} />
          </View>
        ))}
      </View>
    </>
  )
}

interface Entry {
  id: string
  title: string
  icon: IconName
  color: string
  show: boolean
  View: (props: PageProps) => React.ReactNode
}

/** The menu and its pages, grouped and drawn as on the web page. */
export function Manage() {
  const { a } = useLang()
  const permissions = useChat((st) => st.permissions)
  const locked = useAdminLock((st) => st.locked)
  const run = useRun()
  const [page, setPage] = useState('')
  const has = (p: string) => permissions.includes(p)
  const groups: Entry[][] = [
    [
      { id: 'users', title: a.manage.users, icon: 'users', color: '#007aff', show: has('users.read'), View: Users },
      { id: 'invites', title: a.manage.invites, icon: 'ticket', color: '#ff9500', show: has('invites'), View: Invites },
      { id: 'cards', title: a.manage.cards, icon: 'contact', color: '#30b0c7', show: has('cards'), View: Cards },
      { id: 'starter', title: a.manage.starter, icon: 'userCheck', color: '#ff2d55', show: has('starter'), View: Starter },
      { id: 'config', title: a.manage.config, icon: 'slidersHorizontal', color: '#8e8e93', show: has('config'), View: Settings },
    ],
    [
      { id: 'status', title: a.manage.status, icon: 'activity', color: '#34c759', show: has('status'), View: StatusPage },
      { id: 'aws', title: a.manage.aws, icon: 'cloud', color: '#0a84ff', show: has('aws'), View: AwsPage },
      { id: 'epochs', title: a.manage.epochs, icon: 'keyRound', color: '#af52de', show: has('epochs'), View: EpochsPage },
      { id: 'jobs', title: a.manage.jobs, icon: 'timer', color: '#ff9500', show: has('jobs'), View: JobsPage },
      { id: 'audit', title: a.manage.audit, icon: 'scrollText', color: '#5856d6', show: has('audit'), View: AuditPage },
    ],
    [{ id: 'test', title: a.manage.test, icon: 'flaskConical', color: '#8e8e93', show: has('test'), View: TestPage }],
  ]
  // Pages reached from another page: the id of the page above is the start of theirs.
  const inner: Entry[] = [
    { id: 'status/reads', title: a.manage.readCost, icon: 'activity', color: '', show: has('status'), View: ReadsPage },
    { id: 'status/writes', title: a.manage.writeCost, icon: 'activity', color: '', show: has('status'), View: WritesPage },
    { id: 'status/rejected', title: a.manage.recentErrors, icon: 'info', color: '', show: has('status'), View: RejectedPage },
    { id: 'config/wipe-all', title: a.manage.wipeAll, icon: 'info', color: '', show: has('wipe_all'), View: WipeAllPage },
    { id: 'epochs/wipe-messages', title: a.manage.wipeMessages, icon: 'info', color: '', show: has('wipe'), View: WipeMessagesPage },
    { id: 'epochs/wipe-favourites', title: a.manage.wipeFavorites, icon: 'info', color: '', show: has('wipe'), View: WipeFavoritesPage },
  ]
  const open = locked ? undefined : [...groups.flat(), ...inner].find((p) => p.id === page && p.show)
  const up = () => setPage(page.includes('/') ? page.slice(0, page.indexOf('/')) : '')
  useEffect(() => {
    const check = () => {
      if (Date.now() - useAdminLock.getState().last > ADMIN_LOCK_MS) lockAdmin()
    }
    check()
    const timer = setInterval(check, 5000)
    return () => clearInterval(timer)
  }, [])
  // The phone's back button goes up a page; without this it would leave the app, which locks it.
  useEffect(() => {
    if (!open) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      up()
      return true
    })
    return () => back.remove()
  })
  const at = (id: string) => (locked ? undefined : [...groups.flat(), ...inner].find((p) => p.id === id && p.show))
  const layer = (id: string) => {
    const here = at(id)
    return (
      <View style={s.screen}>
        <Header title={here ? here.title : a.manage.title} back={here ? up : undefined} />
        <ScrollView key={locked ? 'locked' : id} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {locked ? (
            <LockScreen />
          ) : here ? (
            <here.View run={run} go={setPage} />
          ) : (
            groups.map((rows, i) =>
              rows.some((p) => p.show) ? (
                <View key={i} style={s.group}>
                  {rows.filter((p) => p.show).map((p) => <MenuRow key={p.id} icon={p.icon} color={p.color} title={p.title} onPress={() => setPage(p.id)} />)}
                </View>
              ) : null,
            )
          )}
        </ScrollView>
      </View>
    )
  }
  // A page of its own for each place: going deeper slides the next one in, and going back takes it away, over the one it came from.
  const parent = page.includes('/') ? page.slice(0, page.indexOf('/')) : ''
  return (
    <SwipeBack key={locked ? 'locked' : page} enter={!!open} onBack={open ? up : undefined} under={open ? layer(parent) : undefined}>
      {layer(page)}
    </SwipeBack>
  )
}
