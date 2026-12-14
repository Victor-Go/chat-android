import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keepAddresses } from '../src/platform/fetch.ts'

const signed = 'https://files.example/o/abc?X-Amz-Signature=0f'

test('a signed address reaches the network unchanged, and nothing is to be stored', async () => {
  let seen: { url: unknown; init?: RequestInit } | null = null
  const fetch_ = keepAddresses((async (url: unknown, init?: RequestInit) => {
    seen = { url, init }
    return new Response('')
  }) as typeof fetch)
  await fetch_(signed, { method: 'GET', cache: 'no-store', headers: { Range: 'bytes=0-1' } })
  const got = seen as unknown as { url: string; init: RequestInit }
  assert.equal(got.url, signed)
  assert.equal(got.init.cache, undefined)
  const headers = got.init.headers as Headers
  assert.equal(headers.get('cache-control'), 'no-store')
  assert.equal(headers.get('range'), 'bytes=0-1')
})
