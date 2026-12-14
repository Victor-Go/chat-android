/**
 * The management pages most used on a phone: users, invites, settings, contact cards, status (calls, jobs, audit log) and the starter
 * administrator. Key destruction, wiping and the usage charts are on the web page only.
 */
import { useCallback, useEffect, useState } from 'react'
import { BackHandler, ScrollView, Switch, Text, View } from 'react-native'
import { adminDeleteUser, adminSetAlias, rawApi, unlockAdmin } from '../../chat-front/src/chat/client'
import { formatBytes } from '../../chat-front/src/chat/format'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { HANDLE_MAX, sanitizeHandleInput } from '../../chat-front/src/chat/validation'
import { Shell } from '../native'
import { useWords } from '../app/words'
import { dateTime } from '../app/dates'
import type { IconName } from './icons'
import { Avatar, Button, C, confirm, errorText, Field, Header, MenuRow, Name, Row, s, Sheet, SwipeBack, Tag, TitleBadge, toast } from './kit'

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
  contactsBlocked: boolean
  canCall: boolean
  canConference: boolean
  ips: { ip: string; at: number }[]
  actions?: Record<'resetFailures' | 'logout' | 'suspend' | 'contactsBlocked' | 'canCall' | 'canConference' | 'alias' | 'delete', boolean>
}

const when = (t: number) => (t ? dateTime(t) : '—')

/** Runs a management request; a locked management asks for the password and tries again. */
function useAdmin() {
  const [again, setAgain] = useState<{ run: () => void } | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { a } = useLang()
  const run = useCallback(<T,>(request: () => Promise<T>, done: (r: T) => void) => {
    const go = () => {
      request().then(done, (e) => {
        if (e instanceof ApiError && e.code === 'stepup_required') setAgain({ run: go })
        else toast(errorText(e))
      })
    }
    go()
  }, [])
  const unlockSheet = (
    <Sheet visible={!!again} onClose={() => setAgain(null)} title={a.manage.locked}>
      <Text style={s.hint}>{a.manage.lockedHint}</Text>
      <Field label={a.currentPassword} value={password} secureTextEntry onChangeText={setPassword} />
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button
        title={a.manage.unlock}
        disabled={!password}
        onPress={() => {
          unlockAdmin(password).then(
            () => {
              const next = again
              setAgain(null)
              setPassword('')
              setError(null)
              next?.run()
            },
            () => setError(a.manage.unlockWrong),
          )
        }}
      />
    </Sheet>
  )
  return { run, unlockSheet }
}

type Run = ReturnType<typeof useAdmin>['run']

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowText, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} />
    </View>
  )
}

function Users({ run }: { run: Run }) {
  const { a } = useLang()
  const w = useWords()
  const [q, setQ] = useState('')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [chosen, setChosen] = useState<string | null>(null)
  const [alias, setAlias] = useState('')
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
      <Text style={s.hint}>{a.manage.total(total)}</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {page > 0 ? <Button title={a.manage.prev} kind="plain" onPress={() => setPage(page - 1)} /> : null}
        {(page + 1) * 20 < total ? <Button title={a.manage.next} kind="plain" onPress={() => setPage(page + 1)} /> : null}
      </View>
      <Sheet visible={!!user} onClose={() => setChosen(null)} title={user ? `@${user.handle}` : ''}>
        {user ? (
          <>
            <Text style={s.hint}>{a.manage.registeredAt} {when(user.createdAt)} · {a.manage.logins} {user.loginCount} · {a.manage.failures} {user.failedCount}</Text>
            {user.ips.map((i) => <Text key={i.ip} style={s.hint}>{i.ip} · {when(i.at)}</Text>)}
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

function Invites({ run }: { run: Run }) {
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

function Settings({ run }: { run: Run }) {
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
    </>
  )
}

function Starter({ run }: { run: Run }) {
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

function Cards({ run }: { run: Run }) {
  const { a } = useLang()
  const [list, setList] = useState<Card[]>([])
  const [recipient, setRecipient] = useState('')
  const [subject, setSubject] = useState('')
  const load = useCallback(() => run(() => rawApi().get<{ cards: Card[] }>('/admin/cards?offset=0&limit=50'), (r) => setList(r.cards)), [run])
  useEffect(load, [load])
  const find = async (handle: string) => {
    const r = await rawApi().get<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(handle)}&offset=0&limit=20`)
    const user = r.users.find((u) => u.handle.toLowerCase() === handle.toLowerCase())
    if (!user) throw new ApiError(404, 'not_found')
    return user.userId
  }
  const issue = () =>
    run(
      async () => rawApi().post('/admin/cards', { recipientId: await find(recipient), subjectId: await find(subject), expiresInDays: 7 }),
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

interface Job {
  name: string
  lastRunAt: number
  lastOk: boolean | null
  attempts: number
}
interface Audit {
  at: number
  actor: string
  action: string
  target: string
}

function Status({ run }: { run: Run }) {
  const { a } = useLang()
  const [status, setStatus] = useState<Record<string, unknown> | null>(null)
  const [calls, setCalls] = useState<{ total: number; relayed: number } | null>(null)
  const permissions = useChat((st) => st.permissions)
  const load = useCallback(() => {
    run(() => rawApi().get<Record<string, unknown>>('/admin/status'), setStatus)
    run(() => rawApi().get<{ total: number; relayed: number }>('/admin/calls'), setCalls)
  }, [run])
  useEffect(load, [load])
  return (
    <>
      {status ? (
        <View style={[s.group, { padding: 12 }]}>
          <Text style={s.hint}>{a.manage.version}: {String(status.version)}</Text>
          <Text style={s.hint}>{a.manage.users_}: {String(status.users)} · {a.manage.online}: {String(status.online)}</Text>
          {typeof status.fileBytes === 'number' ? <Text style={s.hint}>{a.manage.fileBytes}: {formatBytes(status.fileBytes)}</Text> : null}
        </View>
      ) : null}
      {calls ? (
        <View style={[s.group, { padding: 12, gap: 8 }]}>
          <Text style={s.hint}>{a.manage.callsNow}: {a.manage.callsCount(calls.total, calls.relayed)}</Text>
          {permissions.includes('users.manage') ? (
            <Button
              title={a.manage.endAllCalls}
              kind="danger"
              onPress={async () => {
                if (await confirm({ title: a.manage.confirmEndAllCalls, danger: true })) run(() => rawApi().post('/admin/calls/end'), load)
              }}
            />
          ) : null}
        </View>
      ) : null}
    </>
  )
}

function Jobs({ run }: { run: Run }) {
  const { a } = useLang()
  const [jobs, setJobs] = useState<Job[]>([])
  const load = useCallback(() => run(() => rawApi().get<{ jobs: Job[] }>('/admin/jobs'), (r) => setJobs(r.jobs)), [run])
  useEffect(load, [load])
  return (
    <View style={s.group}>
      {jobs.map((j) => (
        <View key={j.name} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.rowText}>{(a.manage.jobNames as Record<string, string>)[j.name] ?? j.name}</Text>
            <Text style={[s.hint, j.lastOk === false && { color: C.danger }]}>
              {j.lastRunAt ? when(j.lastRunAt) : a.manage.never} {j.lastOk === false ? a.manage.jobFailed(j.attempts) : j.lastOk ? a.manage.jobOk : ''}
            </Text>
          </View>
          <Button title={a.manage.runNow} kind="plain" onPress={() => run(() => rawApi().post(`/admin/jobs/${j.name}/run`), load)} />
        </View>
      ))}
    </View>
  )
}

function AuditLog({ run }: { run: Run }) {
  const [audit, setAudit] = useState<Audit[]>([])
  useEffect(() => run(() => rawApi().get<{ audit: Audit[] }>('/admin/audit?offset=0&limit=30'), (r) => setAudit(r.audit)), [run])
  return (
    <View style={s.group}>
      {audit.map((e, i) => (
        <View key={i} style={[s.row, { flexDirection: 'column', alignItems: 'flex-start', gap: 2 }]}>
          <Text style={s.rowText}>{e.actor} · {e.action} · {e.target}</Text>
          <Text style={s.hint}>{when(e.at)}</Text>
        </View>
      ))}
    </View>
  )
}

interface Entry {
  id: string
  title: string
  icon: IconName
  color: string
  show: boolean
  View: (props: { run: Run }) => React.ReactNode
}

/** The menu and its pages, grouped and drawn as on the web page. */
export function Manage() {
  const { a } = useLang()
  const permissions = useChat((st) => st.permissions)
  const { run, unlockSheet } = useAdmin()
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
      { id: 'status', title: a.manage.status, icon: 'activity', color: '#34c759', show: has('status'), View: Status },
      { id: 'jobs', title: a.manage.jobs, icon: 'timer', color: '#ff9500', show: has('jobs'), View: Jobs },
      { id: 'audit', title: a.manage.audit, icon: 'scrollText', color: '#5856d6', show: has('audit'), View: AuditLog },
    ],
  ]
  const open = groups.flat().find((p) => p.id === page && p.show)
  // The phone's back button goes back to the menu; without this it would leave the app, which locks it.
  useEffect(() => {
    if (!page) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setPage('')
      return true
    })
    return () => back.remove()
  }, [page])
  return (
    <SwipeBack onBack={open ? () => setPage('') : undefined}>
    <View style={s.screen}>
      <Header title={open ? open.title : a.manage.title} back={open ? () => setPage('') : undefined} />
      <ScrollView key={page} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {open ? (
          <open.View run={run} />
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
      {unlockSheet}
    </View>
    </SwipeBack>
  )
}
