export type Gauges = {
  /** Context window fill, 0–100; null before the first response. */
  context: number | null
  /** 5-hour usage limit used, 0–100; null off a subscription or before a reading. */
  fiveHour: number | null
  /** 7-day usage limit used, 0–100; null off a subscription or before a reading. */
  sevenDay: number | null
  /** When the prompt cache goes cold, in $.clock.now() ms; null when nothing is cached. */
  cacheExpiresAt: number | null
}

export type Rewrite = {
  /** True while the model is rewriting the draft. */
  isBusy: boolean
  /** The draft as it was before the last rewrite, for Undo; null when none. */
  original: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'master-bar': { gauges: Gauges; now: number; rewrite: Rewrite }
  }
}
