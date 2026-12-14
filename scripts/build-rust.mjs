// Builds rust/opaque for Android and puts the libraries where Gradle packs them.
// Usage: node scripts/build-rust.mjs [abi,abi]   Needs ANDROID_HOME, cargo and the Rust Android targets.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const targets = {
  'arm64-v8a': ['aarch64-linux-android', 'aarch64-linux-android29'],
  'armeabi-v7a': ['armv7-linux-androideabi', 'armv7a-linux-androideabi29'],
  x86_64: ['x86_64-linux-android', 'x86_64-linux-android29'],
}
const abis = (process.argv[2] || 'arm64-v8a,armeabi-v7a,x86_64').split(',').filter((a) => targets[a])
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
if (!sdk) throw new Error('ANDROID_HOME is not set')
const ndk = join(sdk, 'ndk', process.env.NDK_VERSION || readdirSync(join(sdk, 'ndk')).sort().at(-1))
const host = process.platform === 'win32' ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64'
const bin = join(ndk, 'toolchains', 'llvm', 'prebuilt', host, 'bin')
const exe = (name, ext) => join(bin, process.platform === 'win32' ? name + ext : name)

for (const abi of abis) {
  const [triple, clang] = targets[abi]
  const env = {
    ...process.env,
    [`CARGO_TARGET_${triple.toUpperCase().replaceAll('-', '_')}_LINKER`]: exe(`${clang}-clang`, '.cmd'),
    [`CC_${triple.replaceAll('-', '_')}`]: exe(`${clang}-clang`, '.cmd'),
    [`AR_${triple.replaceAll('-', '_')}`]: exe('llvm-ar', '.exe'),
    // 16 KB pages, which newer phones use.
    RUSTFLAGS: '-C link-arg=-Wl,-z,max-page-size=16384',
  }
  execFileSync('cargo', ['build', '--release', '--lib', '--target', triple], { cwd: join(root, 'rust', 'opaque'), env, stdio: 'inherit' })
  const out = join(root, 'android', 'app', 'src', 'main', 'jniLibs', abi)
  mkdirSync(out, { recursive: true })
  copyFileSync(join(root, 'rust', 'opaque', 'target', triple, 'release', 'libchat_opaque.so'), join(out, 'libchat_opaque.so'))
}
