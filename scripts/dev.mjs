// One command to run the app (VS Code: F5). Uses a connected phone if there is one, else opens the Android emulator, then
// builds and installs the debug app, starts the bundler in this terminal, opens the app and its debugger, and then stays: the
// app's log appears here until Ctrl+C (VS Code: Shift+F5).
//   node scripts/dev.mjs
// The tools are taken from ANDROID_HOME and JAVA_HOME, else from the usual places. AVD names the emulator to open.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'build'), { recursive: true })
const windows = process.platform === 'win32'
const exe = windows ? '.exe' : ''
const first = (paths, what) => {
  const found = paths.find((p) => p && existsSync(p))
  if (!found) throw new Error(`${what} not found; set it in the environment`)
  return found
}
const jdksIn = (dir) => (existsSync(dir) ? readdirSync(dir).map((n) => join(dir, n)) : [])

const sdk = first(
  [process.env.ANDROID_HOME, join(homedir(), 'dev-tools', 'android-sdk'), join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk'), join(homedir(), 'Android', 'Sdk')],
  'The Android SDK (ANDROID_HOME)',
)
const java = first([process.env.JAVA_HOME, ...jdksIn(join(homedir(), 'dev-tools', 'jdk'))], 'JDK 17 (JAVA_HOME)')
const env = {
  ...process.env,
  ANDROID_HOME: sdk,
  JAVA_HOME: java,
}
const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
env[pathKey] = [join(homedir(), '.cargo', 'bin'), env[pathKey]].join(delimiter)
// VS Code's debugger is for this script only: what it starts must not wait for it.
delete env.NODE_OPTIONS
delete env.VSCODE_INSPECTOR_OPTIONS

// What this script started stops with it.
const children = []
const start = (command, args, options) => {
  const child = spawn(command, args, options)
  children.push(child)
  return child
}
const stop = () => children.forEach((c) => c.kill())
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => process.exit(0))
process.on('exit', stop)

const adb = join(sdk, 'platform-tools', 'adb' + exe)
const emulator = join(sdk, 'emulator', 'emulator' + exe)
const run = (...args) => execFileSync(adb, args, { encoding: 'utf8' }).trim()
const devices = () => run('devices').split('\n').slice(1).filter((l) => /\tdevice$/.test(l.trim())).map((l) => l.split('\t')[0])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Only a phone on USB or an emulator of this SDK: other Android players on the computer (which also answer adb) are left alone.
const native = (d) => {
  if (!d.startsWith('emulator-')) return !d.includes(':')
  try {
    return run('-s', d, 'emu', 'avd', 'name').length > 0
  } catch {
    return false
  }
}
const usable = () => devices().filter(native)
let device = usable().find((d) => !d.startsWith('emulator-')) ?? usable()[0]
if (!device) {
  const avd = process.env.AVD ?? execFileSync(emulator, ['-list-avds'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0]
  if (!avd) throw new Error('No emulator is set up: create one with avdmanager')
  console.log(`Opening the emulator ${avd} …`)
  // Its own process, so that it stays open when this one stops. -allow-host-audio: the computer's microphone for call tests.
  spawn(emulator, ['-avd', avd, '-allow-host-audio'], { env, detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; !(device = usable()[0]); i++) {
    if (i > 120) throw new Error('The emulator did not appear')
    await sleep(1000)
  }
}
env.ANDROID_SERIAL = device
process.env.ANDROID_SERIAL = device
console.log(`Device: ${device}. Waiting for it to be ready …`)
for (let i = 0; run('shell', 'getprop', 'sys.boot_completed') !== '1'; i++) {
  if (i > 180) throw new Error('The device did not finish starting')
  await sleep(1000)
}

const abi = run('shell', 'getprop', 'ro.product.cpu.abi')
console.log(`Building and installing the app (${abi}); the first time takes a few minutes …`)
const gradle = join(root, 'android', windows ? 'gradlew.bat' : 'gradlew')
const task = ['installDebug', `-PreactNativeArchitectures=${abi}`]
// A .bat file needs the command interpreter.
const [command, args] = windows ? [process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', gradle, ...task]] : [gradle, task]
execFileSync(command, args, { cwd: join(root, 'android'), env, stdio: 'inherit' })

// The chat server on this computer, for a build with no server address: from the checkout beside this one (the branch with the
// app's endpoints while it is not merged). Its data is in memory and goes when it stops.
const serverDir = [process.env.CHAT_SERVER_DIR, join(root, '..', 'chat-server', '.claude', 'worktrees', 'app-unlock', 'server'), join(root, '..', 'chat-server', 'server')].find((d) => d && existsSync(join(d, 'go.mod')))
const serverUp = () => fetch('http://localhost:8788/health').then((r) => r.ok, () => false)
if (!serverDir) console.log('No chat server checkout beside this one; the app needs one on port 8788.')
else if (await serverUp()) console.log('A chat server is already on port 8788; using it.')
else {
  const out = join(root, 'build', 'chat-local' + exe)
  execFileSync('go', ['build', '-o', out, './cmd/local'], { cwd: serverDir, env, stdio: 'inherit' })
  start(out, [], { env: { ...env, PORT: '8788' }, stdio: 'inherit' })
  for (let i = 0; !(await serverUp()); i++) {
    if (i > 60) throw new Error('The local server did not start')
    await sleep(500)
  }
}
const bundlerUp = () => fetch('http://localhost:8081/status').then((r) => r.ok, () => false)
if (await bundlerUp()) console.log('A bundler is already running; using it.')
else {
  console.log('Starting the bundler (Ctrl+C or Shift+F5 stops it) …')
  start(process.execPath, [join(root, 'node_modules', 'react-native', 'cli.js'), 'start'], { cwd: root, env, stdio: 'inherit' })
  for (let i = 0; !(await bundlerUp()); i++) {
    if (i > 60) throw new Error('The bundler did not start')
    await sleep(1000)
  }
}
run('reverse', 'tcp:8081', 'tcp:8081')
run('reverse', 'tcp:8788', 'tcp:8788')
run('shell', 'am', 'force-stop', 'com.victorgo.chat')
run('shell', 'am', 'start', '-n', 'com.victorgo.chat/.MainActivity')
console.log('The app is open on the device.')

// The debugger (breakpoints, console, network): React Native DevTools, once the app has reached the bundler.
let opened = false
for (let i = 0; i < 60 && !opened; i++) {
  await sleep(2000)
  opened = await fetch('http://localhost:8081/open-debugger', { method: 'POST' }).then((r) => r.ok, () => false)
}
console.log(opened ? 'The debugger is open in its own window.' : 'The debugger did not open: press j in the bundler, or open the menu in the app.')

console.log("The app's log follows. Ctrl+C (Shift+F5) ends.")
run('logcat', '-c')
const log = start(adb, ['logcat', '-v', 'brief', 'ReactNativeJS:V', 'ReactNative:W', 'AndroidRuntime:E', '*:S'], { env, stdio: 'inherit' })
// Keeps this script, and with it the debug session, until the device goes or it is stopped.
await new Promise((done) => log.on('exit', done))
process.exit(0)
