import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPasswordChar, PASSWORD_SYMBOLS } from '../chat-front/src/chat/validation.ts'
import { LETTERS, NUMBERS, SYMBOLS } from '../src/ui/keyboardLayout.ts'

const pages = [...LETTERS, ...NUMBERS, ...SYMBOLS].flatMap((row) => Array.from(row))

test('every key of the keyboard writes a character a password may hold', () => {
  for (const c of pages) assert.ok(isPasswordChar(c), `${c} is on the keyboard but not allowed`)
  for (const c of pages) assert.ok(isPasswordChar(c.toUpperCase()), `${c.toUpperCase()} (shifted) is not allowed`)
})

test('every character a password may hold is on the keyboard', () => {
  const typeable = new Set([...pages, ...pages.map((c) => c.toUpperCase()), ' '])
  for (const c of PASSWORD_SYMBOLS) assert.ok(typeable.has(c), `${c} is allowed but has no key`)
})

test('the symbol pages are those of the iOS English keyboard', () => {
  assert.equal(new Set([...NUMBERS, ...SYMBOLS].flatMap((row) => Array.from(row)).filter((c) => !/[0-9]/.test(c))).size, PASSWORD_SYMBOLS.length)
  assert.deepEqual(LETTERS.map((r) => r.length), [10, 9, 7])
  assert.deepEqual(NUMBERS.map((r) => r.length), [10, 10, 5])
  assert.deepEqual(SYMBOLS.map((r) => r.length), [10, 10, 5])
})
