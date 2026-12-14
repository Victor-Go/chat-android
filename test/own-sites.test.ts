// The in-app browser checks addresses natively; its list must be the web page's.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const names = (source, pattern) => [...source.match(pattern)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])

test('the in-app browser and the web page agree on our own sites', () => {
  const web = read('chat-front/src/chat/links.ts')
  const app = read('android/app/src/main/java/com/victorgo/chat/BrowserModule.kt')
  for (const name of ['OWN_HOSTS', 'OWN_DOMAINS']) {
    assert.deepEqual(names(app, new RegExp(`${name} = listOf\\(([^)]*)\\)`)), names(web, new RegExp(`${name} = \\[([^\\]]*)\\]`)), name)
  }
})
