/**
 * The checks of the verification build, run both on the phone (native libraries behind the shims) and on Node (the web page's
 * libraries). Everything it tests is the chat-front code itself.
 */
import { sealFavoriteText, openFavoriteText } from '../../chat-front/src/chat/crypto/favorite'
import { fromB64, toB64 } from '../../chat-front/src/chat/crypto/b64'
import { generateIdentity } from '../../chat-front/src/chat/crypto/keys'
import { KX_EPOCHS, unwrapKey, wrapKey } from '../../chat-front/src/chat/crypto/kx'
import { decryptMessage, encryptMessage, type Binding } from '../../chat-front/src/chat/crypto/message'
import { PasswordFlow } from '../../chat-front/src/chat/crypto/opaque'
import { newMasterKey, openRecord, sealRecord, unwrapMasterKey, wrapMasterKey } from '../../chat-front/src/chat/crypto/vault'
import { Api } from '../../chat-front/src/chat/net/api'
import { solvePart, type Challenge } from '../../chat-front/src/chat/workers/solve'
import { sha256 } from '@noble/hashes/sha2.js'
import { randomBytes } from '../../chat-front/src/lib/crypto/secrets'

const epochs = { current: 7, labels: new Map([[7, 'spike']]) }
const binding: Binding = { conv: 'c1', senderId: 'u1', clientMsgId: 'm1', gen: 0 }
const TEXT = '你好, hello 🎉'

export interface Vectors {
  kek: string
  wrappedMK: string
  record: string
  seed: string
  chatKey: string
  wrappedKey: string
  message: string
  favorite: string
}

export async function makeVectors(): Promise<Vectors> {
  const kek = randomBytes(32)
  const mk = newMasterKey()
  const identity = generateIdentity()
  const chatKey = randomBytes(32)
  return {
    kek: toB64(kek),
    wrappedMK: await wrapMasterKey(mk, kek),
    record: await sealRecord(mk, 'u1', 'r1', 3, { text: TEXT }),
    seed: toB64(identity.seed),
    chatKey: toB64(chatKey),
    wrappedKey: await wrapKey(identity.publicKey, chatKey, KX_EPOCHS),
    message: (await encryptMessage(chatKey, epochs, { k: 'text', text: TEXT, sentAt: 1 }, binding)).ct,
    favorite: await sealFavoriteText(mk, { gen: 2, constant: 'spike' }, 'u1', 'f1', TEXT),
  }
}

function same(what: string, got: unknown, want: unknown): void {
  if (got !== want) throw new Error(`${what} differs`)
}

export async function checkVectors(v: Vectors): Promise<void> {
  const mk = await unwrapMasterKey(v.wrappedMK, fromB64(v.kek))
  same('record', (await openRecord<{ text: string }>(mk, 'u1', 'r1', 3, v.record)).text, TEXT)
  const chatKey = await unwrapKey(fromB64(v.seed), v.wrappedKey, KX_EPOCHS)
  same('wrapped key', toB64(chatKey), v.chatKey)
  const m = await decryptMessage(chatKey, epochs, v.message, binding)
  same('message', m.k === 'text' && m.text, TEXT)
  same('favorite', await openFavoriteText(mk, { gen: 2, constant: 'spike' }, 'u1', 'f1', 2, v.favorite), TEXT)
  // A wrong key must be refused, not give other text.
  let refused = false
  await unwrapMasterKey(v.wrappedMK, new Uint8Array(32)).catch(() => (refused = true))
  same('wrong key refused', refused, true)
}

// ---------- the sign-in flows of client.ts, against a running server ----------
async function pow(api: Api, action: string, subject: string): Promise<{ id: string; nonces: number[] }> {
  const c = await api.post<Challenge>('/pow/challenge', { action, subject })
  return { id: c.id, nonces: Array.from({ length: c.parts }, (_, i) => solvePart(c, i) as number) }
}

export interface Account {
  handle: string
  password: string
}
export interface Signed {
  api: Api
  /** SHA-256 of the master key: the same for the account that made it and for whoever signs in to it. */
  mkHash: string
}

export async function register(base: string, a: Account, inviteCode: string): Promise<Signed> {
  const api = new Api(base)
  const flow = new PasswordFlow(a.password)
  const registrationRequest = await flow.startRegistration()
  const solution = await pow(api, 'register', a.handle.toLowerCase())
  const start = await api.post<{ regId: string; userId: string; registrationResponse: string }>('/auth/register/start', { handle: a.handle, inviteCode, pow: solution, registrationRequest })
  const done = await flow.finishRegistration(start.registrationResponse, start.userId)
  const mk = newMasterKey()
  const session = await api.post<{ sessionToken: string }>('/auth/register/finish', { regId: start.regId, registrationRecord: done.registrationRecord, publicKey: generateIdentity().publicKey, wrappedMK: await wrapMasterKey(mk, done.kek) })
  api.token = session.sessionToken
  flow.wipe()
  return { api, mkHash: toB64(sha256(mk)) }
}

export async function login(base: string, a: Account): Promise<Signed> {
  const api = new Api(base)
  const flow = new PasswordFlow(a.password)
  const startLoginRequest = await flow.startLogin()
  const solution = await pow(api, 'login', a.handle.toLowerCase())
  const start = await api.post<{ loginId: string; userId: string; loginResponse: string }>('/auth/login/start', { handle: a.handle, pow: solution, startLoginRequest })
  const done = await flow.finishLogin(start.loginResponse, start.userId)
  if (!done) throw new Error('wrong password')
  const session = await api.post<{ sessionToken: string; wrappedMK: string }>('/auth/login/finish', { loginId: start.loginId, finishLoginRequest: done.finishLoginRequest })
  api.token = session.sessionToken
  const mk = await unwrapMasterKey(session.wrappedMK, done.kek)
  flow.wipe()
  return { api, mkHash: toB64(sha256(mk)) }
}

/** The proof of work at the strength of the real server (16 parts of 8 MiB), to time it. */
export function timePow(parts = 16, bits = 3): number {
  const c: Challenge = { id: 'spike', salt: toB64(new Uint8Array(16)), parts, bits, memKiB: 8192, iterations: 1, multiplier: 1, expiresAt: 0 }
  const t = Date.now()
  for (let i = 0; i < parts; i++) solvePart(c, i)
  return Date.now() - t
}
