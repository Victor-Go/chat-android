/**
 * The server lets only listed origins open the live channel, and React Native would send one made from the server's own address. The
 * app sends the origin it was built with (the web page's).
 */
let origin = ''
export const setSocketOrigin = (value: string): void => {
  origin = value
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Native = globalThis.WebSocket as any

class OriginWebSocket extends Native {
  constructor(url: string) {
    // React Native takes headers as a third argument.
    super(url, null, origin ? { headers: { origin } } : {})
  }
}
globalThis.WebSocket = OriginWebSocket as unknown as typeof WebSocket
