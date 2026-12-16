/**
 * Sign-in with a short code (docs/app-unlock.md of the server). The phone keeps no code and nothing a code can be checked against:
 * the value it sends is made with a key that never leaves it, and the server checks and counts.
 */
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { argon2, randomBytes } from 'react-native-quick-crypto'
import { attachLocalData, enrollDevice, masterKey, resume, type EnrollBy, type SessionPayload } from '../../chat-front/src/chat/client'
import { newHeader, openHeader, type Header } from '../../chat-front/src/chat/lockbox/box'
import type { Kept } from '../../chat-front/src/chat/lockbox/keeper'
import { isUnlockInfo, openAfterCode } from '../../chat-front/src/chat/lockbox/unlocked'
import { deviceKey, headerSlot, MEDIA_MAX, store } from './localData'
import { ApiError } from '../../chat-front/src/chat/net/api'
import { useChat } from '../../chat-front/src/chat/store'
import { solveInWorkers } from '../../chat-front/src/chat/workers/client'
import type { Challenge } from '../../chat-front/src/chat/workers/solve'
import { importAesKey, open, seal } from '../../chat-front/src/lib/crypto/aead'
import { fromB64, toB64, utf8 } from '../platform/bytes'
import { clientInfo } from '../platform/clientInfo'
import { Alerts, Keys } from '../native'
import { server } from './server'

export const DAYS = [1, 3, 7, 14] as const
export type Days = (typeof DAYS)[number]

export interface Registration {
  v: 1
  deviceId: string
  salt: string
  argon: { m: number; t: number; p: number }
  expiresAt: number
  /** The account. Registrations from before there was local data have it inside `box` only, until their first unlock. */
  userId?: string
  /** The master key under the share, for a registration from before there was local data. */
  box?: string
  /** The data key of the local data, wrapped. */
  lockbox?: Header
}

/** What the unlock screen is told. `gone`: the registration is over and the local data has been deleted. */
export type UnlockResult =
  | { kind: 'ok' }
  | { kind: 'wrong'; attemptsLeft: number }
  | { kind: 'gone'; reason: 'attempts' | 'expired' | 'ended' }
  | { kind: 'password' } // the phone's key cannot be used: sign in with the password
  | { kind: 'retry'; code: 'network' | 'timeout' | 'busy' | 'rate_limited' | 'internal' | 'protocol_unsupported' }

const ARGON = { m: 64 * 1024, t: 3, p: 1 }
const LOCAL = utf8('chat/app/local/v1')

export async function registration(): Promise<Registration | null> {
  try {
    const raw = await Keys.readState()
    const r = raw ? (JSON.parse(raw) as Registration) : null
    return r?.v === 1 ? r : null
  } catch {
    return null
  }
}

/**
 * Deletes everything kept on the phone, the keys first: without them nothing that is left opens. False when neither the keys nor the
 * registration could be deleted.
 */
export async function forget(): Promise<boolean> {
  pending = null
  work = null
  Alerts.forget()
  const gone = await Keys.wipe().then(
    () => true,
    () => false,
  )
  await store.wipe().catch(() => undefined)
  return gone
}

/** The value of a code: Argon2id, then the key that never leaves the phone. */
function valueOf(code: string, salt: Uint8Array, p: Registration['argon']): Promise<string> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: utf8(code), nonce: salt, parallelism: p.p, tagLength: 32, memory: p.m, passes: p.t }, (error, out) => {
      if (error) return reject(error)
      const bytes = new Uint8Array(out)
      Keys.hmac(toB64(bytes)).then(resolve, reject).finally(() => bytes.fill(0))
    })
  })
}

const localKey = (share: string) => {
  const raw = hkdf(sha256, fromB64(share), undefined, LOCAL, 32)
  return importAesKey(raw).finally(() => raw.fill(0))
}

async function boxUp(share: string, content: object): Promise<string> {
  const nonce = new Uint8Array(randomBytes(12))
  const inner = await seal(await localKey(share), nonce, LOCAL, utf8(JSON.stringify(content)))
  const both = new Uint8Array(nonce.length + inner.length)
  both.set(nonce)
  both.set(inner, nonce.length)
  return Keys.seal(toB64(both))
}

async function unbox(share: string, box: string): Promise<{ userId: string; handle: string; mk: string }> {
  const both = fromB64(await Keys.open(box))
  const plain = await open(await localKey(share), both.subarray(0, 12), LOCAL, both.subarray(12))
  return JSON.parse(new TextDecoder().decode(plain))
}

/**
 * Registers this phone. It takes the ticket of the password sign-in that just happened or, given `by`, the password.
 * A ticket the server no longer takes is answered with `pow_invalid`. `again`: the codes of a registration there is are being set again.
 */
export async function enroll(code: string, duress: string | null, days: Days, by?: EnrollBy, again = false): Promise<void> {
  const me = useChat.getState().me
  const mk = masterKey()
  if (!server.api || !me || !mk) throw new ApiError(401, 'unauthorized')
  try {
    const salt = new Uint8Array(randomBytes(16))
    // New keys end what the codes there are now can do, and the request may still fail (no network). So setting the codes again keeps
    // the keys there are, and a try that fails leaves the old codes working.
    const r = await enrollDevice(async () => {
      const signKey = again ? await Keys.current() : await Keys.create()
      const verifier = await valueOf(code, salt, ARGON)
      // Without a duress code the server gets a random value of the same shape.
      const duressVerifier = duress ? await valueOf(duress, salt, ARGON) : toB64(new Uint8Array(randomBytes(32)))
      return { signKey, verifier, duressVerifier, days }
    }, by)
    const state: Registration = {
      v: 1,
      deviceId: r.deviceId,
      userId: me.userId,
      salt: toB64(salt),
      argon: ARGON,
      expiresAt: r.expiresAt,
      ...(typeof r.n === 'number'
        ? { lockbox: await newHeader(deviceKey, { userId: me.userId, deviceId: r.deviceId }, { n: r.n, share: r.share }, mk) }
        : { box: await boxUp(r.share, { userId: me.userId, handle: me.handle, mk: toB64(mk) }) }),
    }
    // What an earlier registration kept is of no use to this one.
    await store.wipe().catch(() => undefined)
    await Keys.writeState(JSON.stringify(state))
  } finally {
    mk.fill(0)
  }
}

// ---------- unlocking ----------
let work: { deviceId: string; made: number; solved: Promise<{ id: string; nonces: number[] }> } | null = null
/** The attempt that got no answer: sending it again is not counted twice. */
let pending: { attemptId: string; verifier: string } | null = null

/** Does the proof of work while the code is being typed. */
export function prepare(deviceId: string): void {
  if (!server.api || (work && work.deviceId === deviceId && Date.now() - work.made < 90_000)) return
  const solved = server.api
    .request<Challenge>('POST', '/pow/challenge', { action: 'devunlock', subject: deviceId }, { keepSession: true })
    .then(async (c) => ({ id: c.id, nonces: await solveInWorkers(c, () => undefined) }))
  solved.catch(() => (work = null))
  work = { deviceId, made: Date.now(), solved }
}

interface Answer {
  k: 'ok' | 'wiped'
  share?: string
  expiresAt?: number
  session?: SessionPayload
  lockbox?: unknown
}

/** Whose data this is: the master key's box of an earlier registration says, and a registration with local data has it in the box's place. */
async function openWhatIsKept(reg: Registration, share: string, info: unknown): Promise<{ mk: Uint8Array; kept?: Kept } | null> {
  if (!reg.userId && !reg.box) return null
  let userId = reg.userId
  let earlier: Uint8Array | null = null
  if (reg.box && !reg.lockbox) {
    const local = await unbox(share, reg.box)
    userId = local.userId
    earlier = fromB64(local.mk)
  }
  if (!userId) return null
  const owner = { userId, deviceId: reg.deviceId }
  if (isUnlockInfo(info)) {
    if (earlier) await Keys.writeState(JSON.stringify({ ...reg, userId }))
    const opened = await openAfterCode({ share, info, owner, device: deviceKey, slot: headerSlot(reg.deviceId), store, mediaMax: MEDIA_MAX, earlierMasterKey: async () => {
      if (!earlier) throw new Error('none')
      return earlier.slice()
    } })
    earlier?.fill(0)
    return opened.kind === 'open' ? { mk: opened.mk, kept: opened.kept } : null
  }
  // A server that says nothing about local data (an older one, put back).
  if (earlier) return { mk: earlier }
  if (!reg.lockbox) return null
  const opened = await openHeader(reg.lockbox, deviceKey, owner, reg.lockbox.wraps.map((w) => ({ n: w.n, share })))
  opened?.dk.fill(0)
  return opened ? { mk: opened.mk } : null
}

export const canRetry = (): boolean => pending !== null

/** Sends a code (or, with null, the last one again). */
export async function unlock(code: string | null): Promise<UnlockResult> {
  const reg = await registration()
  const api = server.api
  if (!reg || !api) return { kind: 'password' }
  if (code !== null) pending = null
  try {
    pending ??= { attemptId: toB64(new Uint8Array(randomBytes(16))), verifier: await valueOf(code as string, fromB64(reg.salt), reg.argon) }
  } catch {
    return { kind: 'password' }
  }
  const { attemptId, verifier } = pending
  for (let tries = 0; ; tries++) {
    try {
      prepare(reg.deviceId)
      const pow = await work!.solved
      work = null // a challenge is used once
      let signature: string
      try {
        signature = await Keys.sign(`chat-unlock-v1\n${reg.deviceId}\n${pow.id}\n${attemptId}\n${verifier}`)
      } catch {
        return { kind: 'password' }
      }
      const answer = await api.request<Answer>('POST', '/auth/device/unlock', { deviceId: reg.deviceId, attemptId, verifier, pow, signature, client: clientInfo(), lockbox: { chg: '' } }, { keepSession: true })
      pending = null
      if (answer.k === 'wiped') {
        await forget()
        // The duress code ends what the phone could say about who signed in: the reminders' key goes as well.
        await Keys.forgetHints().catch(() => undefined)
        return { kind: 'gone', reason: 'ended' }
      }
      if (!answer.share) return { kind: 'retry', code: 'internal' }
      const opened = await openWhatIsKept(reg, answer.share, answer.lockbox)
      if (!opened) return { kind: 'password' }
      if (answer.session) {
        try {
          await resume(answer.session, opened.mk, () => undefined, opened.kept)
        } catch (e) {
          opened.kept?.box.lock()
          throw e
        }
      } else {
        // With no session in the answer, the one this app already has goes on (a call kept it).
        opened.mk.fill(0)
        if (opened.kept) attachLocalData(opened.kept)
      }
      return { kind: 'ok' }
    } catch (e) {
      work = null
      if (__DEV__) console.warn('unlock', e instanceof ApiError ? `${e.status} ${e.code}` : e)
      if (!(e instanceof ApiError)) return { kind: 'retry', code: 'internal' }
      const reason = e.extra.reason
      const code_ = e.code as string
      if (code_ === 'pow_invalid' && tries === 0) continue
      if (code_ === 'unlock_wrong') {
        pending = null
        return { kind: 'wrong', attemptsLeft: Number(e.extra.attemptsLeft ?? 0) }
      }
      // Only the server saying so deletes anything.
      if (code_ === 'device_revoked') {
        await forget()
        return { kind: 'gone', reason: reason === 'attempts' || reason === 'expired' ? reason : 'ended' }
      }
      if (code_ === 'bad_signature') return { kind: 'password' }
      if (e.status === 429) return { kind: 'retry', code: 'rate_limited' }
      if (code_ === 'network' || code_ === 'timeout' || code_ === 'busy' || code_ === 'protocol_unsupported') return { kind: 'retry', code: code_ }
      return { kind: 'retry', code: 'internal' }
    }
  }
}

/** The person takes this phone off their account (needs a live session). */
export async function remove(): Promise<boolean> {
  const told = server.api
    ? await server.api.request('DELETE', '/auth/device', undefined, { keepSession: true }).then(
        () => true,
        () => false,
      )
    : false
  // Either is enough: without the share nothing here opens, and without the keys the share opens nothing.
  return (await forget()) || told
}
