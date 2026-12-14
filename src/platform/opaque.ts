import { NativeModules } from 'react-native'

/**
 * Stands in for `@serenity-kit/opaque` (WebAssembly, which Hermes does not run): the same calls, answered by rust/opaque.
 * The calls are synchronous, as the web library's are.
 */
const native = NativeModules.ChatOpaque as { call(op: string, args: string): string }

function call<T>(op: string, args: object): T {
  const r = JSON.parse(native.call(op, JSON.stringify(args))) as { ok?: T; error?: string }
  if (r.error !== undefined) throw new Error(r.error)
  return r.ok as T
}

type Ids = { client?: string; server?: string }
type Stretching = 'memory-constrained'

export const ready = Promise.resolve()

export const client = {
  startRegistration: (a: { password: string }) =>
    call<{ clientRegistrationState: string; registrationRequest: string }>('startRegistration', a),
  finishRegistration: (a: { password: string; registrationResponse: string; clientRegistrationState: string; identifiers?: Ids; keyStretching?: Stretching }) =>
    call<{ registrationRecord: string; exportKey: string; serverStaticPublicKey: string }>('finishRegistration', a),
  startLogin: (a: { password: string }) => call<{ clientLoginState: string; startLoginRequest: string }>('startLogin', a),
  finishLogin: (a: { password: string; loginResponse: string; clientLoginState: string; identifiers?: Ids; keyStretching?: Stretching }) =>
    call<{ finishLoginRequest: string; sessionKey: string; exportKey: string; serverStaticPublicKey: string } | null>('finishLogin', a) ?? undefined,
}
