import { argon2Sync } from 'react-native-quick-crypto'

/**
 * Stands in for `@noble/hashes/argon2.js` in the shared proof-of-work solver: the same call, computed natively (Argon2id in JavaScript
 * would take minutes on a phone).
 */
export function argon2id(password: Uint8Array, salt: Uint8Array, o: { m: number; t: number; p: number; dkLen?: number }): Uint8Array {
  return new Uint8Array(
    argon2Sync('argon2id', { message: password, nonce: salt, parallelism: o.p, tagLength: o.dkLen ?? 32, memory: o.m, passes: o.t }),
  )
}
