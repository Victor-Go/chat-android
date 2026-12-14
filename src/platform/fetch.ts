/**
 * React Native's `fetch` is the whatwg polyfill, and for a GET with `cache: 'no-store'` it adds `_=<time>` to the address. A signed
 * address of the file storage is refused with anything added to it, so no picture or voice message could be downloaded. The same
 * wish is said with a header instead, which the network library underneath obeys by storing nothing.
 */
export function keepAddresses(real: typeof fetch): typeof fetch {
  return (input, init) => {
    const mode = init?.cache
    if (mode !== 'no-store' && mode !== 'no-cache') return real(input, init)
    const { cache: _cache, ...rest } = init as RequestInit
    const headers = new Headers(rest.headers)
    headers.set('cache-control', mode)
    return real(input, { ...rest, headers })
  }
}
