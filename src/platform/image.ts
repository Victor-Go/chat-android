/**
 * `chat/image.ts` with the drawing done natively: the choice of sizes, qualities and the preview is the web page's own code.
 */
import { fitPicture, fitToBudget, IMAGE_MAX_BYTES, ImageError, outputFormat, sealedLength, THUMB_MAX_BYTES, THUMB_SIDE, type Compressed, type PictureFormat } from '../../chat-front/src/chat/image'
import { Media } from '../native'
import { fromStd } from './bytes'

export * from '../../chat-front/src/chat/image'

const NO_THUMB_BELOW = 64 * 1024
const THUMB_MIN_RATIO = 3
const THUMB_QUALITIES = [0.7, 0.55, 0.4, 0.3]

/** A picture picked with `Media.pick`; the native side holds it. */
export interface PickedFile {
  type: string
  name: string
  size: number
}

export async function compressImage(file: PickedFile): Promise<Compressed> {
  let size: { width: number; height: number }
  try {
    size = await Media.load()
  } catch {
    throw new ImageError('unreadable')
  }
  try {
    const encode = async (type: PictureFormat, w: number, h: number, q: number): Promise<{ size: number; bytes: Uint8Array }> => {
      const bytes = fromStd(await Media.encode(type, w, h, q))
      return { size: bytes.length, bytes }
    }
    let thumb: Uint8Array | undefined
    if (file.size > NO_THUMB_BELOW && Math.max(size.width, size.height) > THUMB_SIDE) {
      try {
        thumb = (await fitToBudget(size.width, size.height, THUMB_MAX_BYTES, (w, h, q) => encode('image/jpeg', w, h, q), THUMB_QUALITIES, THUMB_SIDE)).out.bytes
      } catch {
        thumb = undefined
      }
    }
    const { out, w, h, type } = await fitPicture(
      size.width,
      size.height,
      IMAGE_MAX_BYTES - (thumb ? sealedLength(thumb.length) : 0),
      outputFormat(file) === 'image/png',
      file.size <= IMAGE_MAX_BYTES,
      encode,
    )
    const bytes = out.bytes
    return thumb && bytes.length >= thumb.length * THUMB_MIN_RATIO ? { bytes, w, h, type, thumb } : { bytes, w, h, type }
  } finally {
    Media.release()
  }
}
