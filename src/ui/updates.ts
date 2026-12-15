/** The questions and messages of the app's updates (the state and the rules are in app/update.ts). */
import { cancelDownload, installNow, resumeDownload } from '../app/update'
import { words } from '../app/words'
import { confirm, toast } from './kit'

export async function installUpdate(): Promise<void> {
  const answer = await installNow()
  if (answer === 'permission') toast(words().updatePermission)
  else if (answer === 'missing' || answer === 'failed') toast(words().updateFailed)
}

/** A downloaded version: shall it be installed now? */
export async function offerUpdate(version: string): Promise<void> {
  const w = words()
  if (await confirm({ title: w.updatePromptTitle(version), body: w.updatePromptBody, yes: w.updateInstall })) await installUpdate()
}

/** The row on the "Me" page was touched. */
export async function touchUpdate(phase: 'available' | 'downloading' | 'ready', version: string): Promise<void> {
  const w = words()
  if (phase === 'downloading') {
    if (await confirm({ title: w.updateCancelAsk, yes: w.updateCancel, danger: true })) cancelDownload()
  } else if (phase === 'ready') await offerUpdate(version)
  else await resumeDownload()
}
