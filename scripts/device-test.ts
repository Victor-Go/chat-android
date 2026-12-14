/**
 * Runs the verification build on a connected device or emulator against a local chat server, and checks the results with the web
 * page's own libraries. Start Metro and install the debug build first.
 *   node scripts/device-test.mjs
 */
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve, join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { client, ready, server as opaqueServer } from '@serenity-kit/opaque'
import { checkVectors, login, makeVectors, register, type Vectors } from '../src/spike/shared'

const root = resolve('.')
const SERVER_DIR = resolve(root, '..', 'chat-server', 'server')
const PORT = 8788
const COLLECT = 8790
const CODE = 'victor-admin-invitation'
const base = (tenant: string) => `http://localhost:${PORT}/t/${tenant}`
const adb = join(process.env.ANDROID_HOME ?? '', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb')

await ready
const webVectors = await makeVectors()
await checkVectors(webVectors)
// A server's answer to some registration, so that a phone without a server can time the key stretching.
const registrationResponse = opaqueServer.createRegistrationResponse({ serverSetup: opaqueServer.createSetup(), userIdentifier: 'u1', registrationRequest: client.startRegistration({ password: 'x' }).registrationRequest }).registrationResponse
mkdirSync(join(root, 'fixtures'), { recursive: true })
writeFileSync(join(root, 'fixtures', 'web-vectors.json'), JSON.stringify({ ...webVectors, registrationResponse }, null, 2) + '\n')
if (process.argv.includes('--vectors-only')) process.exit(0)

execFileSync('go', ['build', '-o', join(root, 'build', 'chat-local.exe'), './cmd/local'], { cwd: SERVER_DIR, stdio: 'inherit' })
const server = spawn(join(root, 'build', 'chat-local.exe'), [], { env: { ...process.env, TEST_HOOKS: '1', PORT: String(PORT) }, stdio: 'ignore' })
process.on('exit', () => server.kill())
for (let i = 0; ; i++) {
  if (await fetch(`http://localhost:${PORT}/health`).then((r) => r.ok, () => false)) break
  if (i > 50) throw new Error('the local server did not start')
  await new Promise((r) => setTimeout(r, 200))
}
for (const id of ['web', 'app']) await fetch(`http://localhost:${PORT}/__test/tenant`, { method: 'POST', body: JSON.stringify({ id }) })

const password = 'Correct-Horse-9 电池'
const webUser = await register(base('web'), { handle: 'web_user', password }, CODE)
const job = { vectors: webVectors, webBase: base('web'), appBase: base('app'), account: { handle: 'web_user', password }, newAccount: { handle: 'app_user', password }, code: CODE }

interface Report {
  lines: string[]
  failed: boolean
  vectors?: Vectors
  loginMkHash?: string
  registerMkHash?: string
}
const report = await new Promise<Report>((done) => {
  const collector = createServer((req, res) => {
    if (req.url === '/job') return void res.end(JSON.stringify(job))
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      res.end('{}')
      done(JSON.parse(body))
    })
  })
  collector.listen(COLLECT, '127.0.0.1')
  for (const p of [PORT, COLLECT, 8081]) execFileSync(adb, ['reverse', `tcp:${p}`, `tcp:${p}`])
  execFileSync(adb, ['shell', 'am', 'force-stop', 'com.victorgo.chat'])
  execFileSync(adb, ['shell', 'am', 'start', '-n', 'com.victorgo.chat/.MainActivity'], { stdio: 'ignore' })
  setTimeout(() => {
    console.error('no report from the device within 5 minutes')
    process.exit(1)
  }, 300_000).unref()
})

for (const line of report.lines) console.log('device:', line)
if (report.failed || !report.vectors) process.exit(1)
await checkVectors(report.vectors)
console.log('ok  node opens everything the device sealed')
if (report.loginMkHash !== webUser.mkHash) throw new Error('the device got another master key')
console.log('ok  account made on the web code signs in on the device, same master key')
const back = await login(base('app'), job.newAccount)
if (back.mkHash !== report.registerMkHash) throw new Error('node got another master key')
console.log('ok  account made on the device signs in with the web code, same master key')
process.exit(0)
