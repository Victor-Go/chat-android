// Proves that the native OPAQUE client (rust/opaque) and the web page's library give the same export key for the same account.
// The server side is the web library's, which the chat server's Go implementation already interoperates with.
// Usage: node scripts/opaque-interop.mjs [--server URL]   (--server: also sign up and in against a running chat server in DEV mode)
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const web = require('@serenity-kit/opaque')
await web.ready

const cli = spawn('cargo', ['run', '--quiet', '--release', '--example', 'cli'], { cwd: new URL('../rust/opaque', import.meta.url), stdio: ['pipe', 'pipe', 'inherit'] })
const lines = createInterface({ input: cli.stdout })[Symbol.asyncIterator]()
async function native(op, args) {
  cli.stdin.write(`${op}\t${JSON.stringify(args)}\n`)
  const { value, done } = await lines.next()
  if (done) throw new Error('native client exited')
  const r = JSON.parse(value)
  if (r.error) throw new Error(r.error)
  return r.ok
}

const webClient = {
  startRegistration: async (a) => web.client.startRegistration(a),
  finishRegistration: async (a) => web.client.finishRegistration(a),
  startLogin: async (a) => web.client.startLogin(a),
  finishLogin: async (a) => web.client.finishLogin(a) ?? null,
}
const nativeClient = Object.fromEntries(Object.keys(webClient).map((op) => [op, (a) => native(op, a)]))

const serverSetup = web.server.createSetup()
const userIdentifier = 'u-interop'
const identifiers = { client: userIdentifier, server: 'chat.victor-go' }
const keyStretching = 'memory-constrained'

async function register(client, password) {
  const start = await client.startRegistration({ password })
  const { registrationResponse } = web.server.createRegistrationResponse({ serverSetup, userIdentifier, registrationRequest: start.registrationRequest })
  return client.finishRegistration({ password, registrationResponse, clientRegistrationState: start.clientRegistrationState, identifiers, keyStretching })
}

async function login(client, password, registrationRecord) {
  const start = await client.startLogin({ password })
  const s = web.server.startLogin({ serverSetup, userIdentifier, registrationRecord, startLoginRequest: start.startLoginRequest, identifiers })
  const done = await client.finishLogin({ password, loginResponse: s.loginResponse, clientLoginState: start.clientLoginState, identifiers, keyStretching })
  if (!done) return null
  const f = web.server.finishLogin({ finishLoginRequest: done.finishLoginRequest, serverLoginState: s.serverLoginState, identifiers })
  assert.equal(f.sessionKey, done.sessionKey, 'session keys differ')
  return done
}

const password = 'Correct-Horse-9 电池'
for (const [a, an] of [[webClient, 'web'], [nativeClient, 'native']]) {
  const made = await register(a, password)
  for (const [b, bn] of [[webClient, 'web'], [nativeClient, 'native']]) {
    const t = Date.now()
    const done = await login(b, password, made.registrationRecord)
    assert.ok(done, `${an} record, ${bn} login: refused`)
    assert.equal(done.exportKey, made.exportKey, `${an} record, ${bn} login: export keys differ`)
    console.log(`ok  registered by ${an}, signed in by ${bn}: same export key (${Date.now() - t} ms)`)
    assert.equal(await login(b, password + 'x', made.registrationRecord), null, `${bn} accepted a wrong password`)
  }
}
console.log('ok  a wrong password is refused by both')
cli.stdin.end()
