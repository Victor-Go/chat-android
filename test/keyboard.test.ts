import assert from 'node:assert/strict'
import { test } from 'node:test'
import { badPasswordChars, isPasswordChar, normalizePassword, PASSWORD_SYMBOLS, sanitizeHandleInput, sanitizeInvite } from '../chat-front/src/chat/validation.ts'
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

test('a key writes the same character into the password as it shows, and the password rule takes it', () => {
  for (const c of [...pages, ...pages.map((x) => x.toUpperCase())]) {
    assert.equal(normalizePassword(c), c, `${c} is changed by the normalisation`)
    assert.equal(badPasswordChars(c).length, 0, `${c} is refused in a password`)
  }
  assert.equal(normalizePassword(' '), ' ')
})

test('the handle and the invite code take letters, digits, _ and - only: the other keys are dimmed there', () => {
  const taken = (field: (text: string) => string) => pages.filter((c) => field(c) === c)
  assert.deepEqual(new Set(taken(sanitizeHandleInput)), new Set([...pages.filter((c) => /^[A-Za-z0-9_-]$/.test(c))]))
  assert.deepEqual(new Set(taken(sanitizeInvite)), new Set([...pages.filter((c) => /^[A-Za-z0-9_-]$/.test(c))]))
})
