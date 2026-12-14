// Bundles scripts/device-test.ts (which imports the shared sources the way the web build does) and runs it.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'

const root = fileURLToPath(new URL('..', import.meta.url))
process.chdir(root)
mkdirSync('build', { recursive: true })
await build({
  entryPoints: ['scripts/device-test.ts'],
  outfile: 'build/device-test.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  nodePaths: ['node_modules'],
  external: ['@serenity-kit/opaque'],
  define: { 'import.meta.env': '{"PROD":true,"DEV":false}' },
  logLevel: 'warning',
})
await import(new URL('../build/device-test.mjs', import.meta.url))
