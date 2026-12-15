interface ImportMeta {
  readonly env: Record<string, string | undefined> & { PROD: boolean }
  readonly hot?: { accept(run: () => void): void }
}

// The web page's commit, named by the shared module that src/platform/clientInfo.ts replaces.
declare const __CHAT_COMMIT__: string
