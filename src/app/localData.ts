/** The phone's side of the local data (chat-front/src/chat/lockbox): where it goes, and the device's half of what opens it. */
import type { DeviceKey, Header, Store } from '../../chat-front/src/chat/lockbox/box'
import type { HeaderSlot } from '../../chat-front/src/chat/lockbox/unlocked'
import { fromB64, toB64 } from '../platform/bytes'
import { Keys, LocalStore } from '../native'

/** The most pictures and recordings the phone keeps. */
export const MEDIA_MAX = 300 * 1024 * 1024

export const store: Store = {
  get: async (key) => {
    const v = await LocalStore.get(key)
    return v === null ? null : fromB64(v)
  },
  list: async (prefix) => {
    const flat = await LocalStore.list(prefix)
    const out: [string, Uint8Array][] = []
    for (let i = 0; i < flat.length; i += 2) out.push([flat[i], fromB64(flat[i + 1])])
    return out
  },
  write: async (owner, puts, deletes, deletePrefixes = []) => {
    await LocalStore.write(toB64(owner), puts.flatMap(([k, v]) => [k, toB64(v)]), deletes, deletePrefixes)
  },
  reset: async (owner) => {
    await LocalStore.reset(toB64(owner))
  },
  wipe: async () => {
    await LocalStore.wipe()
  },
}

export const deviceKey: DeviceKey = {
  seal: (plain) => Keys.seal(toB64(plain)),
  open: async (sealed) => fromB64(await Keys.open(sealed)),
}

/** The header lives in the registration's file, which is replaced atomically. */
export function headerSlot(deviceId: string): HeaderSlot {
  const current = async () => {
    const raw = await Keys.readState()
    const r = raw ? (JSON.parse(raw) as { deviceId: string; box?: string; lockbox?: Header }) : null
    if (r?.deviceId !== deviceId) throw new Error('another registration')
    return r
  }
  return {
    read: async () => (await current()).lockbox ?? null,
    write: async (header, confirmed) => {
      const r = await current()
      await Keys.writeState(JSON.stringify({ ...r, lockbox: header, box: confirmed ? undefined : r.box }))
    },
  }
}
