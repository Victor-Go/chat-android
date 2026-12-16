// Unlocking with local data (src/app/device.ts), run for real: the app's and the shared sources, with the phone's native modules,
// the server and the chat client replaced by stand-ins.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const stubs: Record<string, string> = {
  client: `
    const t = globalThis.__t
    export const masterKey = () => new Uint8Array(32).fill(7)
    export const enrollDevice = async (make) => { await make(); return t.enrolled }
    export const resume = async (session, mk, _progress, kept) => { t.resumed = { mk: [...mk], kept } }
    export const attachLocalData = (kept) => { t.attached = kept }
  `,
  api: `export class ApiError extends Error { constructor(status, code, extra = {}) { super(code); Object.assign(this, { status, code, extra }) } }`,
  store: `export const useChat = { getState: () => ({ me: { userId: 'u1', handle: 'carol' } }) }`,
  workers: `export const solveInWorkers = async () => [1]`,
  crypto: `
    import { randomBytes as rb } from 'node:crypto'
    export const randomBytes = rb
    export const argon2 = (_alg, _opts, done) => done(null, new Uint8Array(32).fill(3))
  `,
  info: `export const clientInfo = () => ({})`,
  server: `export const server = { api: { request: (m, p, b) => globalThis.__t.request(m, p, b) } }`,
  native: `
    const t = globalThis.__t
    export const Alerts = { forget() {} }
    export const Keys = {
      create: async () => 'signkey',
      current: async () => 'signkey',
      hmac: async (v) => v,
      sign: async () => 'sig',
      seal: async (v) => 'sealed:' + v,
      open: async (v) => { if (!v.startsWith('sealed:')) throw new Error('key'); return v.slice(7) },
      readState: async () => t.file,
      writeState: async (json) => { t.file = json; return null },
      wipe: async () => { if (t.wipeFails) throw new Error('keystore'); t.file = null; return null },
      forgetHints: async () => null,
    }
    export const LocalStore = {
      get: async (k) => t.rows.get(k) ?? null,
      list: async (p) => [...t.rows].filter(([k]) => k.startsWith(p)).flat(),
      write: async (owner, puts, deletes, prefixes) => {
        if (t.rows.get('!owner') !== owner) throw new Error('another owner')
        for (const p of prefixes) for (const k of [...t.rows.keys()]) if (k.startsWith(p)) t.rows.delete(k)
        for (const k of deletes) t.rows.delete(k)
        for (let i = 0; i < puts.length; i += 2) t.rows.set(puts[i], puts[i + 1])
        return null
      },
      reset: async (owner) => { t.rows.clear(); t.rows.set('!owner', owner); return null },
      wipe: async () => { t.rows.clear(); return null },
    }
  `,
}
const swap: [RegExp, string][] = [
  [/chat-front\/src\/chat\/client$/, 'client'],
  [/chat-front\/src\/chat\/net\/api$/, 'api'],
  [/chat-front\/src\/chat\/store$/, 'store'],
  [/chat-front\/src\/chat\/workers\/client$/, 'workers'],
  [/^react-native-quick-crypto$/, 'crypto'],
  [/\/platform\/clientInfo$/, 'info'],
  [/^\.\/server$/, 'server'],
  [/^\.\.\/native$/, 'native'],
]

interface State {
  file: string | null
  rows: Map<string, string>
  wipeFails: boolean
  enrolled: unknown
  resumed: { mk: number[]; kept?: { committed(n: number): Promise<void>; commit: { n: number } | null } } | null
  attached: unknown
  request: (method: string, path: string, body: unknown) => Promise<unknown>
}
const t = { rows: new Map<string, string>() } as State
;(globalThis as unknown as { __t: State }).__t = t

type Device = typeof import('../src/app/device')
let device: Device
let dir = ''

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'chat-unlock-test-'))
  const outfile = join(dir, 'device.mjs')
  await build({
    entryPoints: [join(root, 'src/app/device.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'error',
    define: { __DEV__: 'false' },
    nodePaths: [join(root, 'node_modules')],
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        for (const [filter, name] of swap) b.onResolve({ filter }, () => ({ path: name, namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: stubs[args.path], loader: 'js' }))
      },
    }],
  })
  device = (await import(pathToFileURL(outfile).href)) as Device
})
after(() => rmSync(dir, { recursive: true, force: true }))

const share = (n: number) => Buffer.alloc(32, n + 1).toString('base64url')
const answer = (n: number, withSession = true) => ({
  k: 'ok',
  share: share(n),
  ...(withSession ? { session: {} } : {}),
  lockbox: { n, next: { n: n + 1, share: share(n + 1) }, chg: 'p.1.c' },
})
let reply: unknown
const saved = () => JSON.parse(t.file as string) as { box?: string; userId?: string; lockbox?: { wraps: { n: number }[] } }
const wraps = () => saved().lockbox?.wraps.map((w) => w.n)
const unlock = (withAnswer: unknown) => {
  reply = withAnswer
  t.resumed = null
  t.attached = null
  return device.unlock('482915')
}
const enroll = (n?: number) => {
  t.enrolled = { deviceId: 'dev1', share: share(n ?? 0), expiresAt: Date.now() + 1e9, ...(n === undefined ? {} : { n }) }
  return device.enroll('482915', '730164', 7)
}

beforeEach(() => {
  t.file = null
  t.rows = new Map()
  t.wipeFails = false
  t.request = async (_m, path) => (path === '/pow/challenge' ? { id: 'pow1' } : reply)
})

test('a new registration is made with local data', async () => {
  await enroll(1)
  assert.deepEqual(wraps(), [1])
  assert.equal(saved().box, undefined)
  assert.deepEqual(await unlock(answer(1)), { kind: 'ok' })
  assert.deepEqual(t.resumed?.mk, Array(32).fill(7))
  assert.deepEqual(wraps(), [1, 2])
  assert.equal(t.resumed?.kept?.commit?.n, 2)
  await t.resumed?.kept?.committed(2)
  assert.deepEqual(wraps(), [2])
})

test('a registration from 1.8.0 changes over at its first unlock, without a password', async () => {
  await enroll()
  const before = JSON.parse(t.file as string)
  delete before.userId // 1.8.0 kept the account inside the box only
  t.file = JSON.stringify(before)
  assert.deepEqual(await unlock(answer(0)), { kind: 'ok' })
  assert.deepEqual(t.resumed?.mk, Array(32).fill(7))
  assert.deepEqual(wraps(), [0, 1])
  assert.equal(saved().userId, 'u1')
  assert.ok(saved().box, 'the old box stays until the server has confirmed')
  await t.resumed?.kept?.committed(1)
  assert.deepEqual(wraps(), [1])
  assert.equal(saved().box, undefined)
  assert.deepEqual(await unlock(answer(1)), { kind: 'ok' })
})

test('killed before the commit went out: the same share opens again', async () => {
  await enroll(1)
  await unlock(answer(1))
  assert.deepEqual(await unlock(answer(1)), { kind: 'ok' })
  assert.deepEqual(wraps(), [1, 2])
})

test('killed after the server replaced the share and before its answer: the next share opens', async () => {
  await enroll(1)
  await unlock(answer(1))
  assert.deepEqual(await unlock(answer(2)), { kind: 'ok' })
  assert.deepEqual(wraps(), [2, 3])
})

test('a copy from before a replacement opens nothing', async () => {
  await enroll(1)
  const copy = t.file
  await unlock(answer(1))
  await t.resumed?.kept?.committed(2)
  t.file = copy
  assert.deepEqual(await unlock(answer(2)), { kind: 'password' })
  assert.equal(t.resumed, null)
})

test('while a call kept the session, the data is opened again and no new session is taken', async () => {
  await enroll(1)
  assert.deepEqual(await unlock(answer(1, false)), { kind: 'ok' })
  assert.equal(t.resumed, null)
  assert.ok(t.attached)
})

test('a server without local data still opens the master key', async () => {
  await enroll(1)
  assert.deepEqual(await unlock({ k: 'ok', share: share(1), session: {} }), { kind: 'ok' })
  assert.deepEqual(t.resumed?.mk, Array(32).fill(7))
  assert.equal(t.resumed?.kept, undefined)
})

test('the duress code deletes the registration and the data', async () => {
  await enroll(1)
  t.rows.set('msg|x|y', 'z')
  assert.deepEqual(await unlock({ k: 'wiped' }), { kind: 'gone', reason: 'ended' })
  assert.equal(t.file, null)
  assert.equal(t.rows.size, 0)
})

test('signing out is finished when either the server was told or the keys are gone', async () => {
  await enroll(1)
  t.request = async () => { throw new Error('offline') }
  assert.equal(await device.remove(), true)
  await enroll(1)
  t.wipeFails = true
  t.request = async () => ({})
  assert.equal(await device.remove(), true)
})

test('signing out offline with keys that cannot be deleted is reported', async () => {
  await enroll(1)
  t.wipeFails = true
  t.request = async () => { throw new Error('offline') }
  assert.equal(await device.remove(), false)
})
