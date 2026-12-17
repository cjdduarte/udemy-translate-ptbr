// Drives the real service worker with a fake chrome API and a fake OpenRouter.
type Reply = (r: { type: string; error?: string }) => void

const setup = (
  settings: Record<string, unknown> = {},
  { failTitleOnce = false } = {},
) => {
  let onMessage: (req: object, sender: object, reply: Reply) => void = () => {}
  let onInstalled: (d: {
    reason: string
    previousVersion?: string
  }) => void = () => {}
  let session: Record<string, unknown> = {}
  let local: Record<string, unknown> = {
    status: true,
    prompt: 'p',
    selectedProvider: 'openai-compatible',
    providerConfig: {
      apiKey: 'k',
      baseURL: 'https://openrouter.ai/api/v1',
      modelName: 'm',
    },
    ...settings,
  }
  const titles: string[] = []
  const bodies: { messages: { role: string; content: string }[] }[] = []
  const listener = { addListener: () => {} }
  Object.assign(globalThis, {
    chrome: {
      runtime: {
        onInstalled: {
          addListener: (l: typeof onInstalled) => (onInstalled = l),
        },
        onMessage: { addListener: (l: typeof onMessage) => (onMessage = l) },
      },
      storage: {
        onChanged: listener,
        local: {
          get: (_: unknown, cb: (r: object) => void) => cb({ ...local }),
          set: (v: object) => {
            local = { ...local, ...v }
          },
        },
        session: {
          get: async () => session,
          set: async (v: object) => {
            session = { ...session, ...v }
          },
        },
      },
      action: {
        setTitle: async ({ title }: { title: string }) => {
          if (failTitleOnce) {
            failTitleOnce = false
            throw new Error('setTitle failed')
          }
          titles.push(title)
        },
      },
    },
    fetch: async (_: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body))
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: 'ok' } }],
          usage: { total_tokens: 15, cost: 0.001 },
        }),
      }
    },
  })
  jest.isolateModules(() => require('./index'))
  const translate = (source?: string) =>
    new Promise<{ type: string; error?: string }>((done) =>
      onMessage({ type: 'TRANSLATE_TEXT', text: 'Hi', source }, {}, done),
    )
  const settle = () => new Promise((r) => setTimeout(r, 50))
  return {
    translate,
    settle,
    titles,
    bodies,
    install: (reason: string, previousVersion?: string) =>
      onInstalled({ reason, previousVersion }),
    local: () => local,
  }
}

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => jest.restoreAllMocks())

test('sends prompt + lesson context as system, sums usage into the icon title', async () => {
  const s = setup({ promptContext: ' LangGraph ' })
  await Promise.all([s.translate(), s.translate()])
  await s.settle()
  expect(s.titles[s.titles.length - 1]).toBe(
    'Udemy Translate PT-BR\nSessão: 2 legendas · 30 tokens · US$ 0.0020',
  )
  expect(s.bodies[0].messages).toEqual([
    { role: 'system', content: 'p\n\nContext: LangGraph' },
    { role: 'user', content: 'Hi' },
  ])
})

test('with translation off no request reaches the provider', async () => {
  const s = setup({ status: false })
  const reply = await s.translate()
  expect(reply.type).toBe('TRANSLATION_ERROR')
  expect(s.bodies).toHaveLength(0)
})

test('one failed title update does not stop later usage sums', async () => {
  const s = setup({}, { failTitleOnce: true })
  await s.translate()
  await s.settle()
  await s.translate()
  await s.settle()
  expect(s.titles).toEqual([
    'Udemy Translate PT-BR\nSessão: 2 legendas · 30 tokens · US$ 0.0020',
  ])
})

test('an update migrates the old Udemy selector and keeps custom ones', async () => {
  const old = "div[class*='captions-display--captions-container']"
  const s = setup({
    domConfigs: [
      { domain: 'https://www.udemy.com', selector: old },
      { domain: 'https://x.udemy.com', selector: '.mine' },
    ],
  })
  s.install('update', '1.1.0')
  expect(s.local().domConfigs).toEqual([
    {
      domain: 'https://www.udemy.com',
      selector: '[data-purpose="captions-cue-text"]',
    },
    { domain: 'https://x.udemy.com', selector: '.mine' },
  ])
})

test('Coursera is added once when updating from 1.0.x, never re-added after removal', async () => {
  const udemy = {
    domain: 'https://www.udemy.com',
    selector: '[data-purpose="captions-cue-text"]',
  }
  const coursera = {
    domain: 'https://www.coursera.org',
    selector: 'video, [data-testid="customCaptions"] > div > span',
  }
  const fromOld = setup({ domConfigs: [udemy] })
  fromOld.install('update', '1.0.0')
  expect(fromOld.local().domConfigs).toEqual([udemy, coursera])

  const mine = { domain: 'https://www.coursera.org', selector: '.mine' }
  const custom = setup({ domConfigs: [udemy, mine] })
  custom.install('update', '1.0.0')
  expect(custom.local().domConfigs).toEqual([udemy, mine])

  const removed = setup({ domConfigs: [udemy] })
  removed.install('update', '1.1.0')
  expect(removed.local().domConfigs).toEqual([udemy])

  // seletor da primeira 1.1.0, que só via a legenda com estilo próprio do player
  const spanOnly = setup({
    domConfigs: [
      udemy,
      { ...coursera, selector: '[data-testid="customCaptions"] > div > span' },
    ],
  })
  spanOnly.install('update', '1.1.0')
  expect(spanOnly.local().domConfigs).toEqual([udemy, coursera])
})

test('lesson context: default when never set, none when cleared', async () => {
  const unset = setup()
  await unset.translate()
  expect(unset.bodies[0].messages[0].content).toBe(
    'p\n\nContext: This is a subtitle from a course; keep technical terms in English.',
  )
  const cleared = setup({ promptContext: '' })
  await cleared.translate()
  expect(cleared.bodies[0].messages[0].content).toBe('p')
})

test('the prompt gets the caption language and the target language', async () => {
  const s = setup({
    prompt: 'From {source} to {target}.',
    promptContext: '',
    targetLang: 'de',
  })
  await s.translate('es')
  await s.translate() // old messages without a source: English
  expect(s.bodies.map((b) => b.messages[0].content)).toEqual([
    'From Spanish to German.',
    'From English to German.',
  ])
})

test('an update turns the old fixed default prompt into the language template', async () => {
  const old =
    'Translate the following English video subtitle into Brazilian Portuguese. Reply with the translation only, without notes or quotes.'
  const migrated = setup({ prompt: old })
  migrated.install('update')
  expect(migrated.local().prompt).toBe(
    'Translate the following {source} video subtitle into {target}. Reply with the translation only, without notes or quotes.',
  )
  const custom = setup({ prompt: 'my own prompt' })
  custom.install('update')
  expect(custom.local().prompt).toBe('my own prompt')
})

export {}
