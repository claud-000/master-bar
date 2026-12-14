import { atom, read, update } from 'claude-code'
import type { Register, SessionMeasureInput, SessionUsage } from 'claude-code'

import type { Gauges, Rewrite } from '../types'

const EMPTY: Gauges = {
  context: null,
  fiveHour: null,
  sevenDay: null,
  cacheExpiresAt: null,
}

const gauges = atom({ plugin: 'master-bar', key: 'gauges' } as const, EMPTY)
const now = atom({ plugin: 'master-bar', key: 'now' } as const, 0)
const rewrite = atom({ plugin: 'master-bar', key: 'rewrite' } as const, {
  isBusy: false,
  original: null,
} as Rewrite)

/** The instructions the Master prompt rewrite runs under. */
export const MASTER_SYSTEM = `You rewrite a draft prompt that a person is about to send to Claude Code, an agentic coding assistant working in their project.

Turn the draft into a stronger, more ambitious prompt:
- Keep every requirement, name, path, number and constraint in the draft. Never drop or contradict one.
- State the goal and the outcome that counts as done, and how to verify it (tests to run, behaviour to check).
- Raise the ambition where it serves the person: cover edge cases, quality, tests, and the obvious next step they would want, without inventing facts about their project.
- Ask for a short plan before large changes, and for a clear report at the end.
- Write in the person's own voice and language, as a direct request, in plain prose or a short list.

Reply with the rewritten prompt only: no preamble, no quotes, no code fence around it, no commentary.`

/** Reads Claude Code's own figures into the bar's shape. No model call. */
export function toGauges(u: Pick<SessionUsage, 'context' | 'rateLimits' | 'promptCache'> | SessionMeasureInput): Gauges {
  const pct = (kind: string) => u.rateLimits.find(r => r.kind === kind)?.percentUsed ?? null
  const cache = u.promptCache

  return {
    context: u.context.percent ?? null,
    fiveHour: pct('five_hour'),
    sevenDay: pct('seven_day'),
    cacheExpiresAt: cache && cache.isWarm && cache.expiresAt !== undefined ? cache.expiresAt : null,
  }
}

/** Whole minutes left on the cache, rounded up; 0 when cold. */
export function minutesLeft(expiresAt: number | null, at: number): number {
  if (expiresAt === null || at <= 0) return 0
  const ms = expiresAt - at
  return ms > 0 ? Math.ceil(ms / 60_000) : 0
}

const tone = (p: number | null) => (p === null ? 'subtle' : p >= 85 ? 'error' : p >= 60 ? 'warning' : 'success')
const hex = (p: number | null) => (p === null ? '#8a8a8a' : p >= 85 ? '#d9534f' : p >= 60 ? '#d99a2b' : '#3fa66a')

/** A terminal ring: one glyph per quarter. */
export function glyph(p: number | null): string {
  if (p === null) return '○'
  if (p >= 87.5) return '●'
  if (p >= 62.5) return '◕'
  if (p >= 37.5) return '◑'
  if (p >= 12.5) return '◔'
  return '○'
}

/** A desktop ring: an SVG donut filled to `p` percent. */
export function ringSvg(p: number | null): string {
  const r = 9
  const c = 2 * Math.PI * r
  const fill = p === null ? 0 : Math.max(0, Math.min(100, p))
  const dash = ((fill / 100) * c).toFixed(2)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">` +
    `<circle cx="11" cy="11" r="${r}" fill="none" stroke="#8a8a8a" stroke-opacity="0.3" stroke-width="3"/>` +
    `<circle cx="11" cy="11" r="${r}" fill="none" stroke="${hex(p)}" stroke-width="3" stroke-linecap="round" ` +
    `stroke-dasharray="${dash} ${c.toFixed(2)}" transform="rotate(-90 11 11)"/></svg>`
  )
}

const shown = (p: number | null) => (p === null ? '–' : `${Math.round(p)}%`)

export const register: Register = (on, options) => {
  const model = typeof options.model === 'string' && options.model ? options.model : 'opus'

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const g = toGauges(await $.session.usage())
    const t0 = await $.clock.now()
    await update($, gauges, () => g)
    await update($, now, () => t0)
    // The minutes-left figure needs a clock; the gauges come from session.measure.
    $.clock.every(20_000, () => {
      void (async () => {
        const t = await $.clock.now()
        await update($, now, () => t)
      })()
    })
    return result
  })

  on('session.measure', async ($, e, next) => {
    const g = toGauges(e)
    const t = await $.clock.now()
    await update($, gauges, () => g)
    await update($, now, () => t)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const g = await read($, gauges)
    const t = await read($, now)
    const rw = await read($, rewrite)
    const mins = minutesLeft(g.cacheExpiresAt, t)
    const isWarm = mins > 0

    const { Box, Text, Button } = $.ui.resolve(e)
    // Desktop draws real SVG rings; the terminal has no Svg, so it draws glyphs.
    const Svg = e.surface === 'desktop' ? $.ui.resolve(e).Svg : null

    const ring = (name: string, title: string, p: number | null) => (
      <Box key={name} flexDirection="row" alignItems="center" marginRight={2}>
        {Svg ? (
          <Svg source={ringSvg(p)} alt={`${title} ${shown(p)} used`} width={18} height={18} />
        ) : (
          <Text color={tone(p)}>{glyph(p)}</Text>
        )}
        <Text dimColor> {name} </Text>
        <Text color={tone(p)}>{shown(p)}</Text>
      </Box>
    )

    const press = async () => {
      const current = await read($, rewrite)
      if (current.isBusy) return
      const { text } = await $.prompt.read()
      const draft = text.trim()
      if (!draft) {
        $.ui.toast('Master prompt: type a draft in the prompt box first.')
        return
      }
      await update($, rewrite, r => ({ ...r, isBusy: true }))
      try {
        const reply = await $.model.complete({
          model,
          system: MASTER_SYSTEM,
          prompt: `Here is my draft prompt. Rewrite it.\n\n<draft>\n${draft}\n</draft>`,
          maxTokens: 4000,
          timeoutMs: 120_000,
        })
        if (!reply.isAnswered || !reply.text.trim()) {
          const why = reply.isAnswered ? 'empty reply' : reply.reason
          $.ui.toast(`Master prompt failed (${why}); your draft is unchanged.`)
          return
        }
        const filled = await $.prompt.fill({ text: reply.text.trim(), mode: 'replace' })
        if (!filled.isFilled) {
          $.ui.toast('Master prompt: the prompt box is busy; your draft is unchanged.')
          return
        }
        await update($, rewrite, r => ({ ...r, original: text }))
        $.ui.toast('Master prompt: draft rewritten. Read it, then send, or press Undo.')
      } finally {
        await update($, rewrite, r => ({ ...r, isBusy: false }))
      }
    }

    const undo = async () => {
      const r = await read($, rewrite)
      if (r.original === null) return
      await $.prompt.fill({ text: r.original, mode: 'replace' })
      await update($, rewrite, x => ({ ...x, original: null }))
    }

    return (
      <Box flexDirection="row" alignItems="center" flexWrap="wrap">
        {ring('ctx', 'Context window', g.context)}
        {ring('5h', '5-hour limit', g.fiveHour)}
        {ring('7d', '7-day limit', g.sevenDay)}
        <Box flexDirection="row" marginRight={2}>
          <Text color={isWarm ? 'warning' : 'subtle'}>{isWarm ? '♨ ' : '❄ '}</Text>
          <Text dimColor>cache </Text>
          <Text color={isWarm ? 'warning' : 'subtle'}>{isWarm ? `warm ${mins}m` : 'cold'}</Text>
        </Box>
        <Button
          key="master"
          label={rw.isBusy ? 'Master prompt…' : 'Master prompt'}
          variant="primary"
          hotkey="m"
          onPress={press}
        />
        {rw.original !== null && !rw.isBusy ? <Button key="undo" label="Undo" hotkey="u" onPress={undo} /> : null}
      </Box>
    )
  })
}
