/** A UTF-8 decoder for engines without `TextDecoder`. With `fatal`, malformed input throws, as in a browser. */
export class Utf8Decoder {
  private readonly fatal: boolean
  constructor(_label = 'utf-8', options: { fatal?: boolean } = {}) {
    this.fatal = !!options.fatal
  }

  decode(bytes: Uint8Array): string {
    const units: number[] = []
    let out = ''
    const bad = () => {
      if (this.fatal) throw new TypeError('invalid UTF-8')
      units.push(0xfffd)
    }
    let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
    while (i < bytes.length) {
      const b = bytes[i++]
      if (b < 0x80) units.push(b)
      else {
        const more = b >= 0xc2 && b <= 0xdf ? 1 : b >= 0xe0 && b <= 0xef ? 2 : b >= 0xf0 && b <= 0xf4 ? 3 : 0
        let code = b & (0x3f >> more)
        let ok = more > 0
        for (let k = 0; ok && k < more; k++) {
          const low = k === 0 && b === 0xe0 ? 0xa0 : k === 0 && b === 0xf0 ? 0x90 : 0x80
          const high = k === 0 && b === 0xed ? 0x9f : k === 0 && b === 0xf4 ? 0x8f : 0xbf
          if (i >= bytes.length || bytes[i] < low || bytes[i] > high) ok = false
          else code = (code << 6) | (bytes[i++] & 0x3f)
        }
        if (!ok) bad()
        else if (code < 0x10000) units.push(code)
        else units.push(0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff))
      }
      if (units.length >= 0x2000) out += String.fromCharCode(...units.splice(0))
    }
    return out + String.fromCharCode(...units)
  }
}
