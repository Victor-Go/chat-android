/**
 * The management pages that show how the server runs and the ones that destroy things: status and its sub pages, jobs, the audit log,
 * AWS, storage keys, wiping, and the test switches. The same data, words and confirmations as on the web page.
 */
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { rawApi, wipeEverything, type Progress } from '../../chat-front/src/chat/client'
import { formatBytes } from '../../chat-front/src/chat/format'
import { errorOf } from '../../chat-front/src/chat/i18nApp'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { useChat } from '../../chat-front/src/chat/store'
import { useLang } from '../../chat-front/src/chat/useChat'
import { dateTime } from '../app/dates'
import { Button, C, confirm, Field, MenuRow, s } from './kit'

export type Run = <T>(request: () => Promise<T>, done: (r: T) => void) => void
export interface PageProps {
  run: Run
  go: (page: string) => void
}

export const when = (t: number) => (t ? dateTime(t) : '—')

const Line = ({ label, value }: { label: string; value: string | number }) => (
  <View style={[s.row, { minHeight: 44 }]}>
    <Text style={[s.rowText, { flex: 1 }]}>{label}</Text>
    <Text style={[s.hint, { flexShrink: 1, textAlign: 'right' }]} selectable>{value}</Text>
  </View>
)

const Item = ({ title, sub, value }: { title: string; sub?: string; value?: string | number }) => (
  <View style={s.row}>
    <View style={{ flex: 1 }}>
      <Text style={s.rowText}>{title}</Text>
      {sub ? <Text style={s.hint}>{sub}</Text> : null}
    </View>
    {value !== undefined ? <Text style={s.hint}>{value}</Text> : null}
  </View>
)

const Group = ({ header, footer, children }: { header?: string; footer?: string; children: React.ReactNode }) => (
  <View style={{ gap: 4 }}>
    {header ? <Text style={s.section}>{header}</Text> : null}
    <View style={s.group}>{children}</View>
    {footer ? <Text style={s.hint}>{footer}</Text> : null}
  </View>
)

interface Status {
  version: string
  users: number
  online: number
  groups: number
  counters: { messages: number; fileBytes: number; errors: Record<string, number>; relay?: { frames: number; forwarded: number; bytes: number } }
  recentErrors: { at: number; status: number; code: string; method: string; path: string; n?: number }[]
  rejected?: { status: number; code: string; method: string; route: string; count: number }[]
  rejectedPaths?: string[]
  readCost?: { route: string; calls: number; units: number }[]
  writeCost?: { route: string; calls: number; units: number }[]
  relayTickets?: { used: number; limit: number }
  statsWriteFailures?: number
  countersFrom?: number
}

function useStatus(run: Run) {
  const { a } = useLang()
  const [status, setStatus] = useState<Status | null>(null)
  const load = useCallback(() => run(() => rawApi().get<Status>('/admin/status'), setStatus), [run])
  useEffect(load, [load])
  return { status, load, since: status?.countersFrom ? a.manage.since(when(status.countersFrom)) : '' }
}

const units = (rows?: { units: number }[]) => (rows ?? []).reduce((n, r) => n + r.units, 0).toFixed(1)

interface Calls {
  calls: { id: string; people: { handle: string }[]; relayed: boolean }[]
  total: number
  relayed: number
}

export function StatusPage({ run, go }: PageProps) {
  const { a } = useLang()
  const { status: st, load, since } = useStatus(run)
  const permissions = useChat((x) => x.permissions)
  const [calls, setCalls] = useState<Calls | null>(null)
  const loadCalls = useCallback(() => run(() => rawApi().get<Calls>('/admin/calls'), setCalls), [run])
  useEffect(loadCalls, [loadCalls])
  if (!st) return null
  const errors = Object.entries(st.counters.errors).map(([k, v]) => `${k}: ${v}`).join(', ')
  const endAll = async () => {
    if (await confirm({ title: a.manage.confirmEndAllCalls, danger: true })) run(() => rawApi().post('/admin/calls/end'), loadCalls)
  }
  const reset = async () => {
    if (await confirm({ title: a.manage.resetStatus, body: a.manage.confirmResetStatus, danger: true })) run(() => rawApi().post('/admin/status/reset'), load)
  }
  return (
    <>
      <Group>
        <Line label={a.manage.version} value={st.version} />
        <Line label={a.manage.users_} value={st.users} />
        <Line label={a.manage.online} value={st.online} />
        <Line label={a.groups} value={st.groups} />
        <Line label={a.manage.messages} value={st.counters.messages} />
        <Line label={a.manage.fileBytes} value={formatBytes(st.counters.fileBytes)} />
        <Line label={a.manage.errors} value={errors || a.manage.empty} />
      </Group>
      {st.counters.relay || st.relayTickets ? (
        <Group header={a.manage.relayGroup} footer={a.manage.relayNote}>
          {st.counters.relay ? <Line label={a.manage.relayFrames} value={st.counters.relay.frames} /> : null}
          {st.counters.relay ? <Line label={a.manage.relayForwarded} value={st.counters.relay.forwarded} /> : null}
          {st.counters.relay ? <Line label={a.manage.relayBytes} value={formatBytes(st.counters.relay.bytes)} /> : null}
          {st.relayTickets ? <Line label={a.manage.relayTickets} value={`${st.relayTickets.used} / ${st.relayTickets.limit}`} /> : null}
        </Group>
      ) : null}
      {calls && Array.isArray(calls.calls) ? (
        <>
          <Group header={a.manage.callsGroup} footer={a.manage.callsNote}>
            <Line label={a.manage.callsNow} value={a.manage.callsCount(calls.total, calls.relayed)} />
            {calls.calls.map((c) => <Line key={c.id} label={c.people.map((p) => p.handle).join(', ')} value={c.relayed ? a.manage.callRelayed : a.manage.callDirect} />)}
          </Group>
          {permissions.includes('users.manage') ? <Button title={a.manage.endAllCalls} kind="danger" onPress={() => void endAll()} /> : null}
        </>
      ) : null}
      <Group footer={[since, st.statsWriteFailures ? a.manage.statsNote(st.statsWriteFailures) : ''].filter(Boolean).join(' ')}>
        <MenuRow icon="info" color="#ff3b30" title={a.manage.recentErrors} value={String(st.recentErrors.length)} onPress={() => go('status/rejected')} />
        <MenuRow icon="activity" color="#007aff" title={a.manage.readCost} value={units(st.readCost)} onPress={() => go('status/reads')} />
        <MenuRow icon="activity" color="#ff9500" title={a.manage.writeCost} value={units(st.writeCost)} onPress={() => go('status/writes')} />
      </Group>
      <Button title={a.manage.resetStatus} kind="danger" onPress={() => void reset()} />
    </>
  )
}

function Cost({ run, kind }: { run: Run; kind: 'reads' | 'writes' }) {
  const { a } = useLang()
  const { status, since } = useStatus(run)
  if (!status) return null
  const rows = (kind === 'reads' ? status.readCost : status.writeCost) ?? []
  return (
    <Group footer={`${kind === 'reads' ? a.manage.readCostNote : a.manage.writeCostNote} ${since}`.trim()}>
      {rows.length === 0 ? <Line label={a.manage.empty} value="" /> : null}
      {rows.map((r) => <Item key={r.route} title={r.route} sub={a.manage.readCostRow(r.calls, (r.units / Math.max(1, r.calls)).toFixed(1))} value={r.units.toFixed(1)} />)}
    </Group>
  )
}
export const ReadsPage = ({ run }: PageProps) => <Cost run={run} kind="reads" />
export const WritesPage = ({ run }: PageProps) => <Cost run={run} kind="writes" />

export function RejectedPage({ run }: PageProps) {
  const { a } = useLang()
  const { status, since } = useStatus(run)
  if (!status) return null
  const none = <Line label={a.manage.empty} value="" />
  return (
    <>
      <Group header={a.manage.rejectedTotals} footer={`${a.manage.recentErrorsNote} ${since}`.trim()}>
        {(status.rejected ?? []).length === 0 ? none : null}
        {(status.rejected ?? []).map((r) => (
          <Item key={`${r.status} ${r.code} ${r.method} ${r.route}`} title={r.code === 'other' ? a.manage.rejectedOther : `${r.status} ${r.code}`} sub={r.code === 'other' ? undefined : `${r.method} ${r.route}`} value={r.count} />
        ))}
      </Group>
      <Group header={a.manage.rejectedLatest}>
        {status.recentErrors.length === 0 ? none : null}
        {status.recentErrors.map((e) => (
          <Item key={`${e.status} ${e.code} ${e.method} ${e.path}`} title={`${e.status} ${e.code}${e.n ? ` ×${e.n}` : ''}`} sub={`${e.method} ${e.path}\n${when(e.at)}`} />
        ))}
      </Group>
      <Group header={a.manage.rejectedPaths} footer={a.manage.rejectedPathsNote}>
        {(status.rejectedPaths ?? []).length === 0 ? none : null}
        {(status.rejectedPaths ?? []).map((p) => <Item key={p} title={p} />)}
      </Group>
    </>
  )
}

interface Job {
  name: string
  lastRunAt: number
  lastOk: boolean | null
  attempts: number
  error?: string
}

export function JobsPage({ run }: PageProps) {
  const { a } = useLang()
  const [jobs, setJobs] = useState<Job[]>([])
  const load = useCallback(() => run(() => rawApi().get<{ jobs: Job[] }>('/admin/jobs'), (r) => setJobs(r.jobs)), [run])
  useEffect(load, [load])
  return (
    <Group footer={a.manage.jobsNote}>
      {jobs.map((j) => (
        <View key={j.name} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.rowText}>{(a.manage.jobNames as Record<string, string>)[j.name] ?? j.name}</Text>
            <Text style={[s.hint, j.lastOk === false && { color: C.danger }]}>
              {j.lastOk === null ? a.manage.never : j.lastOk ? a.manage.jobOk : a.manage.jobFailed(j.attempts)}
              {j.lastRunAt ? ` · ${a.manage.lastRun}: ${when(j.lastRunAt)}` : ''}
            </Text>
            {j.error ? <Text style={[s.hint, { color: C.danger }]}>{j.error}</Text> : null}
          </View>
          <Button title={a.manage.runNow} kind="plain" onPress={() => run(() => rawApi().post(`/admin/jobs/${j.name}/run`), load)} />
        </View>
      ))}
    </Group>
  )
}

const PAGE = 20

export function Pager({ page, total, onChange }: { page: number; total: number; onChange: (p: number) => void }) {
  const { a } = useLang()
  const pages = Math.max(1, Math.ceil(total / PAGE))
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <Button title={a.manage.prev} kind="plain" disabled={page === 0} onPress={() => onChange(page - 1)} />
      <Text style={s.hint}>{pages > 1 ? `${a.manage.page(page + 1, pages)} · ` : ''}{a.manage.total(total)}</Text>
      <Button title={a.manage.next} kind="plain" disabled={page + 1 >= pages} onPress={() => onChange(page + 1)} />
    </View>
  )
}

interface Entry {
  at: number
  actor: string
  action: string
  target: string
}

export function AuditPage({ run }: PageProps) {
  const { a } = useLang()
  const [rows, setRows] = useState<Entry[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  useEffect(
    () =>
      run(
        () => rawApi().get<{ audit: Entry[]; total: number }>(`/admin/audit?offset=${page * PAGE}&limit=${PAGE}`),
        (r) => {
          setRows(r.audit)
          setTotal(r.total)
        },
      ),
    [page, run],
  )
  return (
    <>
      <Group>
        {rows.length === 0 ? <Line label={a.manage.empty} value="" /> : null}
        {rows.map((r, i) => <Item key={i} title={`${r.action}${r.target ? ` · ${r.target}` : ''}`} sub={`@${r.actor} · ${when(r.at)}`} />)}
      </Group>
      <Pager page={page} total={total} onChange={setPage} />
    </>
  )
}

interface Aws {
  snapshot: {
    fetchedAt: number
    lambdas: { name: string; invocations: number; errors: number; throttles: number; avgMs: number; maxMs: number }[]
    tables: { name: string; readProvisioned: number; writeProvisioned: number; items: number; sizeBytes: number; readUnits: number; writeUnits: number; readPeak: number; writePeak: number; readThrottles: number; writeThrottles: number; indexes: { name: string; readProvisioned: number; writeProvisioned: number }[] }[]
    apis: { name: string; kind: 'http' | 'websocket'; requests: number; connects: number }[]
    bucket: { name: string; sizeBytes: number; objects: number } | null
    provisionedRead: number
    provisionedWrite: number
  } | null
  error: string
  failedAt: number
  refreshing: boolean
  nextAt: number
}

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const perSecond = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1))

export function AwsPage({ run }: PageProps) {
  const { a } = useLang()
  const m = a.manage
  const tick = useChat((x) => x.awsTick)
  const [data, setData] = useState<Aws | null>(null)
  useEffect(() => run(() => rawApi().get<Aws>('/admin/aws'), setData), [run, tick])
  if (!data) return null
  const snap = data.snapshot
  const refresh = () =>
    run(
      () =>
        rawApi().post<Aws>('/admin/aws/refresh').catch((e) => {
          // A request is already there: read where things stand.
          if (e instanceof ApiError && e.status === 409) return rawApi().get<Aws>('/admin/aws')
          throw e
        }),
      setData,
    )
  return (
    <>
      <Group footer={m.awsNote}>
        <Line label={m.awsUpdated} value={snap ? when(snap.fetchedAt) : m.awsNone} />
        <Line label={m.awsNext} value={when(data.nextAt)} />
        {data.error ? <Item title={m.awsFailed(when(data.failedAt))} sub={data.error} /> : null}
      </Group>
      <Button title={data.refreshing ? m.awsWaiting : m.awsRefresh} disabled={data.refreshing} onPress={refresh} />
      {snap ? (
        <>
          <Group header={m.awsLambda}>
            {snap.lambdas.map((l) => <Item key={l.name} title={l.name} sub={`${num(l.invocations)} ${m.awsInvocations} · ${m.awsErrors} ${num(l.errors)} · ${m.awsThrottles} ${num(l.throttles)}`} value={`${Math.round(l.avgMs)} / ${Math.round(l.maxMs)} ms`} />)}
          </Group>
          {snap.tables.map((t) => (
            <Group key={t.name} header={`DynamoDB · ${t.name.endsWith('ephemeral') ? m.awsEphemeral : t.name.endsWith('main') ? m.awsMain : ''} (${t.name})`}>
              <Item title={m.awsProvisioned} sub={t.indexes.map((x) => `${x.name} ${x.readProvisioned} / ${x.writeProvisioned}`).join(' · ') || undefined} value={`${t.readProvisioned} / ${t.writeProvisioned}`} />
              <Line label={m.awsConsumed} value={`${num(t.readUnits)} / ${num(t.writeUnits)}`} />
              <Line label={m.awsPeak} value={`${perSecond(t.readPeak)} / ${perSecond(t.writePeak)}`} />
              <Line label={m.awsTableThrottles} value={`${num(t.readThrottles)} / ${num(t.writeThrottles)}`} />
              <Line label={m.awsItems} value={num(t.items)} />
              <Line label={m.awsSize} value={formatBytes(t.sizeBytes)} />
            </Group>
          ))}
          <Group header={m.awsTotal}>
            <Line label={m.awsProvisioned} value={`${snap.provisionedRead} / ${snap.provisionedWrite}`} />
          </Group>
          <Group header={m.awsApis}>
            {snap.apis.map((x) => <Item key={x.name} title={x.name} sub={x.kind === 'websocket' ? `${m.awsConnects} ${num(x.connects)}` : undefined} value={`${num(x.requests)} ${x.kind === 'websocket' ? m.awsMessages : m.awsRequests}`} />)}
          </Group>
          {snap.bucket ? (
            <Group header={`S3 · ${snap.bucket.name}`}>
              <Line label={m.awsSize} value={formatBytes(snap.bucket.sizeBytes)} />
              <Line label={m.awsObjects} value={num(snap.bucket.objects)} />
            </Group>
          ) : null}
        </>
      ) : null}
    </>
  )
}

interface Epochs {
  retentionDays: number
  messages: { id: number; createdAt: number; expiresAt: number; current: boolean; replacement: boolean }[]
  favorites: { id: number; createdAt: number; current: boolean }[]
}

export function EpochsPage({ run, go }: PageProps) {
  const { a } = useLang()
  const permissions = useChat((x) => x.permissions)
  const [rows, setRows] = useState<Epochs | null>(null)
  const load = useCallback(() => run(() => rawApi().get<Epochs>('/admin/epochs'), setRows), [run])
  useEffect(load, [load])
  const act = (path: string) => run(() => rawApi().post(path), load)
  const destroy = async (what: string, path: string) => {
    if (await confirm({ title: a.manage.destroy, body: a.manage.confirmDestroy(what), danger: true, yes: a.manage.destroy })) act(path)
  }
  if (!rows) return null
  return (
    <>
      <Group header={a.manage.messageEpochs} footer={a.manage.messageEpochsNote(rows.retentionDays)}>
        {rows.messages.map((e) => (
          <View key={e.id} style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.rowText}>#{e.id}{e.current ? ` · ${a.manage.current}` : ''}{e.replacement ? ` · ${a.manage.replacementTag}` : ''}</Text>
              <Text style={s.hint}>{a.manage.created}: {when(e.createdAt)}{'\n'}{a.manage.destroyOn}: {when(e.expiresAt)}</Text>
            </View>
            {e.current ? (
              <Button title={a.manage.prepare} kind="plain" onPress={() => act(`/admin/epochs/${e.id}/prepare`)} />
            ) : (
              <Button title={a.manage.destroy} kind="danger" onPress={() => void destroy(`#${e.id}`, `/admin/epochs/${e.id}/revoke`)} />
            )}
          </View>
        ))}
      </Group>
      <Group header={a.manage.favEpochs} footer={a.manage.favEpochsNote}>
        {rows.favorites.map((e) => (
          <View key={e.id} style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.rowText}>#{e.id}{e.current ? ` · ${a.manage.current}` : ''}</Text>
              <Text style={s.hint}>{a.manage.created}: {when(e.createdAt)}</Text>
            </View>
            <Button title={a.manage.destroy} kind="danger" onPress={() => void destroy(`#${e.id}`, `/admin/fav-epochs/${e.id}/revoke`)} />
          </View>
        ))}
      </Group>
      <Button title={a.manage.newFavEpoch} kind="plain" onPress={() => act('/admin/fav-epochs/new')} />
      {permissions.includes('wipe') ? (
        <>
          <Button title={a.manage.wipeMessages} kind="danger" onPress={() => go('epochs/wipe-messages')} />
          <Button title={a.manage.wipeFavorites} kind="danger" onPress={() => go('epochs/wipe-favourites')} />
        </>
      ) : null}
    </>
  )
}

function Wipe({ run, go, scope }: PageProps & { scope: 'messages' | 'favorites' }) {
  const { a } = useLang()
  const [word, setWord] = useState('')
  const title = scope === 'messages' ? a.manage.wipeMessages : a.manage.wipeFavorites
  return (
    <>
      <Text style={s.hint}>{scope === 'messages' ? a.manage.wipeMessagesHint : a.manage.wipeFavoritesHint}</Text>
      <Field value={word} onChangeText={setWord} />
      <Button title={title} kind="danger" disabled={word !== 'WIPE'} onPress={() => run(() => rawApi().post('/admin/wipe', { confirm: 'WIPE', scope }), () => go('epochs'))} />
    </>
  )
}
export const WipeMessagesPage = (p: PageProps) => <Wipe {...p} scope="messages" />
export const WipeFavoritesPage = (p: PageProps) => <Wipe {...p} scope="favorites" />

export function WipeAllPage() {
  const { m, a } = useLang()
  const [word, setWord] = useState('')
  const [password, setPassword] = useState('')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const wipe = () => {
    setError(null)
    setProgress({ step: 'derive' })
    // On success every session is gone, this one included, and the app goes back to the sign-in by itself.
    void wipeEverything(password, setProgress).catch((e) => {
      setProgress(null)
      setError(e instanceof ApiError && e.code === 'unauthorized' ? a.manage.unlockWrong : errorOf(a, e))
    })
  }
  return (
    <>
      <Text style={s.hint}>{a.manage.wipeAllHint}</Text>
      <Field value={word} onChangeText={setWord} />
      <Field keyboard label={m.password} value={password} onChangeText={setPassword} secureTextEntry />
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button title={progress ? a.working : a.manage.wipeAll} kind="danger" disabled={word !== a.manage.wipeAllWord || !password || !!progress} onPress={wipe} />
    </>
  )
}

/** Switches for trying things out, typed as commands. What is switched on lives in memory and is gone after signing out. */
export function TestPage() {
  const { a } = useLang()
  const msgNumbers = useChat((x) => x.msgNumbers)
  const userIds = useChat((x) => x.userIds)
  const [command, setCommand] = useState('')
  const submit = () => {
    const [verb, name, ...rest] = command.trim().split(/\s+/)
    const key = name === 'msg_number' ? 'msgNumbers' : name === 'userid' ? 'userIds' : null
    // Anything else does nothing and says nothing.
    if ((verb !== 'activate' && verb !== 'deactivate') || key === null || rest.length > 0) return
    useChat.setState({ [key]: verb === 'activate' })
    setCommand('')
  }
  return (
    <>
      <Field label={a.manage.testCommand} value={command} onChangeText={setCommand} onSubmitEditing={submit} />
      <Button title={a.manage.testRun} onPress={submit} />
      {msgNumbers || userIds ? (
        <Group>
          {msgNumbers ? <Line label="msg_number" value={a.manage.switchOn} /> : null}
          {userIds ? <Line label="userid" value={a.manage.switchOn} /> : null}
        </Group>
      ) : null}
    </>
  )
}
