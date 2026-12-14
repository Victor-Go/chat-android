/**
 * `chat/workers/client.ts` without workers: the same solver (natively computed Argon2id), part by part, letting the screen draw in
 * between.
 */
import { solvePart, type Challenge } from '../../chat-front/src/chat/workers/solve'

export class Cancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

let generation = 0
export function cancelWork(): void {
  generation++
}

export async function solveInWorkers(challenge: Challenge, onProgress: (fraction: number) => void): Promise<number[]> {
  const mine = generation
  const nonces: number[] = []
  for (let part = 0; part < challenge.parts; part++) {
    await new Promise((r) => setTimeout(r, 0))
    const nonce = solvePart(challenge, part, () => mine !== generation)
    if (nonce === null || mine !== generation) throw new Cancelled()
    nonces.push(nonce)
    onProgress(nonces.length / challenge.parts)
  }
  return nonces
}
