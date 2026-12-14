import { base64, base64urlnopad } from '@scure/base'

export const toB64 = (b: Uint8Array): string => base64urlnopad.encode(b)
export const fromB64 = (s: string): Uint8Array => base64urlnopad.decode(s)
export const toStd = (b: Uint8Array): string => base64.encode(b)
export const fromStd = (s: string): Uint8Array => base64.decode(s)
export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)
