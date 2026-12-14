import webVectors from '../../fixtures/web-vectors.json'
import { PasswordFlow } from '../../chat-front/src/chat/crypto/opaque'
import { checkVectors, login, makeVectors, register, timePow, type Account, type Vectors } from './shared'

interface Job {
  vectors: Vectors
  webBase: string
  appBase: string
  account: Account
  newAccount: Account
  code: string
}

/** Runs on start. With scripts/device-test.mjs listening, it also signs in against the local server and reports back. */
export async function runSelfTest(show: (line: string) => void): Promise<void> {
  const report = { lines: [] as string[], failed: false, vectors: undefined as Vectors | undefined, loginMkHash: '', registerMkHash: '' }
  const say = (line: string) => {
    report.lines.push(line)
    console.log('CHATSPIKE', line)
    show(line)
  }
  const step = async (name: string, run: () => Promise<string | void>) => {
    const t = Date.now()
    try {
      const detail = await run()
      say(`ok  ${name} (${Date.now() - t} ms)${detail ? ' ' + detail : ''}`)
    } catch (e) {
      report.failed = true
      say(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  let job: Job | null = null
  try {
    const res = await fetch('http://localhost:8790/job')
    job = (await res.json()) as Job
  } catch {
    say('没有连到测试脚本，只做本机自检')
  }

  await step('打开网页版代码加密的数据', () => checkVectors((job?.vectors ?? webVectors) as Vectors))
  await step('本机加密再解开', async () => {
    report.vectors = await makeVectors()
    await checkVectors(report.vectors)
  })
  await step('工作量证明（16 × 8 MiB）', async () => `${timePow()} ms`)
  await step('OPAQUE 原生模块（Argon2id 64 MiB）', async () => {
    const flow = new PasswordFlow('Correct-Horse-9 电池')
    await flow.startRegistration()
    await flow.finishRegistration((webVectors as unknown as { registrationResponse: string }).registrationResponse, 'u1')
    flow.wipe()
  })
  if (job) {
    const j = job
    await step('网页版注册的账号在本机登录', async () => {
      report.loginMkHash = (await login(j.webBase, j.account)).mkHash
    })
    await step('本机注册账号', async () => {
      report.registerMkHash = (await register(j.appBase, j.newAccount, j.code)).mkHash
    })
    await step('WebSocket 使用指定的 Origin', async () => {
      const { api } = await login(j.appBase, j.newAccount)
      const open = async (origin: string) => {
        const { ticket } = await api.post<{ ticket: string }>('/auth/ws-ticket', {})
        const url = `${j.appBase.replace('http', 'ws')}/ws?ticket=${encodeURIComponent(ticket)}`
        // React Native takes headers as a third argument.
        const ws = new (WebSocket as unknown as new (u: string, p: null, o: object) => WebSocket)(url, null, { headers: { origin } })
        return new Promise<boolean>((resolve) => {
          ws.onopen = () => {
            ws.close()
            resolve(true)
          }
          ws.onerror = () => resolve(false)
        })
      }
      if (!(await open('http://localhost'))) throw new Error('an allowed origin was refused')
      if (await open('https://elsewhere.example')) throw new Error('the origin header was not sent')
    })
    await fetch('http://localhost:8790/report', { method: 'POST', body: JSON.stringify(report) })
  }
}
