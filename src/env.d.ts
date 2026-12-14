interface ImportMeta {
  readonly env: Record<string, string | undefined> & { PROD: boolean }
  readonly hot?: { accept(run: () => void): void }
}
