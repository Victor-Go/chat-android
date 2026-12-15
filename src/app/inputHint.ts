/**
 * The warning about a keyboard that did not come with the phone, and "do not remind me". What the person said is kept per account and per
 * keyboard, but the phone must not learn from it which accounts signed in here: each answer is a tag (an HMAC under a Keystore key
 * that never leaves the phone, so the file alone can not be tested against an account's id), and the tags are all that is stored.
 * The key outlives a sign-in; it goes with the phone's registration when the server wipes it (the duress code).
 */
import { Keys, Shell } from '../native'

const MAX_TAGS = 200

const tagOf = (userId: string, keyboard: string) => Keys.hint(`keyboard-reminder-v1\n${userId}\n${keyboard}`)

async function tags(): Promise<string[]> {
  try {
    const raw = await Keys.readHints()
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string') : []
  } catch {
    return []
  }
}

/** The keyboard in use when it is not a system one and this account has not asked to stop being told; else null. */
export async function foreignKeyboard(userId: string): Promise<string | null> {
  try {
    const keyboard = await Shell.inputMethod()
    if (!keyboard || keyboard.system) return null
    return (await tags()).includes(await tagOf(userId, keyboard.id)) ? null : keyboard.id
  } catch {
    return null
  }
}

/** This account is not told again about this keyboard. */
export async function stopReminding(userId: string, keyboard: string): Promise<void> {
  try {
    const tag = await tagOf(userId, keyboard)
    const list = (await tags()).filter((t) => t !== tag)
    await Keys.writeHints(JSON.stringify([...list, tag].slice(-MAX_TAGS)))
  } catch {
    // Not kept: it is only asked again.
  }
}
