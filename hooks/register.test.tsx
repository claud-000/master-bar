import { expect, mock, test } from 'claude-code/testing'

import { glyph, minutesLeft, ringSvg, toGauges } from './register'

const BAND = {
  plugin: 'master-bar',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const

const NOW = 1_800_000_000_000
const TOKENS = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const USAGE = {
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 63.5 },
    { kind: 'seven_day', percentUsed: 91 },
  ],
  promptCache: { isWarm: true, expiresAt: NOW + 37 * 60_000 - 5_000, ttl: '1h' as const },
  changed: ['context', 'rateLimits', 'promptCache'] as const,
}

const surfaces = ['terminal', 'desktop'] as const

test('figures come straight from Claude Code’s usage', () => {
  const g = toGauges(USAGE as never)
  expect(g).toEqual({ context: 42, fiveHour: 63.5, sevenDay: 91, cacheExpiresAt: NOW + 37 * 60_000 - 5_000 })
  expect(minutesLeft(g.cacheExpiresAt, NOW)).toBe(37)
  expect(minutesLeft(g.cacheExpiresAt, NOW + 60 * 60_000)).toBe(0)
  expect(minutesLeft(null, NOW)).toBe(0)
  expect([0, 20, 50, 70, 95].map(glyph).join('')).toBe('○◔◑◕●')
  expect(ringSvg(50)).toContain('stroke-dasharray="28.27 56.55"')
})

test('the bar draws rings and a warm cache on both surfaces, with no model call', async ($, on) => {
  let modelCalls = 0
  on('model.complete', () => {
    modelCalls += 1
    return { value: { isAnswered: true as const, text: 'x', usage: TOKENS, model: 'm' } }
  })
  const clock = mock.clock(on, { now: NOW })
  on('session.usage', () => ({ value: { startedAt: NOW, ...USAGE } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.measure(USAGE as never)

  for (const surface of surfaces) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /^42%$/ }))?.text).toBe('42%')
    expect((await ui.find({ type: 'Text', text: /^64%$/ }))?.text).toBe('64%')
    expect((await ui.find({ type: 'Text', text: /^91%$/ }))?.text).toBe('91%')
    expect((await ui.find({ type: 'Text', text: /warm/ }))?.text).toBe('warm 37m')
    expect(await ui.find({ type: 'Button', key: 'master' })).toBeDefined()
    if (surface === 'desktop') {
      expect((await ui.findAll({ type: 'Svg' })).length).toBe(3)
    } else {
      expect(await ui.find({ type: 'Text', text: '◕' })).toBeDefined()
    }
    await ui.unmount()
  }

  // Ten minutes on, the timer has redrawn the minutes left.
  await clock.advance(10 * 60_000)
  const later = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await later.find({ type: 'Text', text: /warm/ }))?.text).toBe('warm 27m')
  await later.unmount()
  expect(modelCalls).toBe(0)
})

test('a cold cache reads cold, and empty limits read as a dash', async ($, on) => {
  mock.clock(on, { now: NOW })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [],
    promptCache: { isWarm: false, ttl: '1h' },
    changed: ['context'],
  })
  for (const surface of surfaces) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /cold/ }))?.text).toBe('cold')
    expect((await ui.findAll({ type: 'Text', text: '–' })).length).toBe(3)
    await ui.unmount()
  }
})

test('Master prompt rewrites the draft into the box, and Undo puts it back', async ($, on) => {
  let box = ''
  const asked: { model: string; prompt: unknown }[] = []
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('model.complete', (_, e) => {
    asked.push({ model: e.model, prompt: e.prompt })
    return { value: { isAnswered: true as const, text: '  Add a dark mode with tests.  ', usage: TOKENS, model: 'm' } }
  })

  for (const surface of surfaces) {
    box = 'add dark mode'
    asked.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'master' })

    expect(asked.length).toBe(1)
    expect(asked[0]?.model).toBe('opus')
    expect(String(asked[0]?.prompt)).toContain('add dark mode')
    expect(box).toBe('Add a dark mode with tests.')

    await ui.press({ key: 'undo' })
    expect(box).toBe('add dark mode')
    expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
    await ui.unmount()
  }
})

test('an empty draft makes no model call', async ($, on) => {
  let modelCalls = 0
  const toasts: string[] = []
  on('prompt.read', () => ({ value: { text: '   ', cursor: 0 } }))
  on('model.complete', () => {
    modelCalls += 1
    return { value: { isAnswered: true as const, text: 'x', usage: TOKENS, model: 'm' } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined }
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })
  expect(modelCalls).toBe(0)
  expect(toasts.join(' ')).toContain('type a draft')
  await ui.unmount()
})

test('a failed call leaves the draft alone', async ($, on) => {
  on('ui.toast', () => ({ value: undefined }))
  let box = 'keep me'
  on('prompt.read', () => ({ value: { text: box, cursor: 0 } }))
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: e.text, cursor: 0 }
  })
  on('model.complete', () => ({ value: { isAnswered: false as const, reason: 'api-error' as const, status: 529, error: 'overloaded', usage: TOKENS } }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(box).toBe('keep me')
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  await ui.unmount()
})

test('the model option picks the rewrite model', { options: { model: 'sonnet' } }, async ($, on) => {
  on('ui.toast', () => ({ value: undefined }))
  let model = ''
  on('prompt.read', () => ({ value: { text: 'hi', cursor: 2 } }))
  on('prompt.fill', (_, e) => ({ isFilled: true, text: e.text, cursor: 0 }))
  on('model.complete', (_, e) => {
    model = e.model
    return { value: { isAnswered: true as const, text: 'Hello.', usage: TOKENS, model: 'm' } }
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })
  expect(model).toBe('sonnet')
  await ui.unmount()
})
