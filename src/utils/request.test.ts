import { translateText, translateWithOpenAICompatible } from './request'

beforeEach(() => {
  Object.assign(globalThis, {
    chrome: {
      storage: {
        local: {
          get: (_: unknown, cb: (r: object) => void) =>
            cb({
              selectedProvider: 'openai-compatible',
              providerConfig: {
                apiKey: 'k',
                baseURL: 'https://openrouter.ai/api/v1',
                modelName: 'm',
              },
            }),
        },
      },
    },
  })
})

const respond = (status: number, body: object) =>
  Object.assign(globalThis, {
    fetch: async () => ({
      ok: status < 400,
      status,
      statusText: '',
      text: async () => JSON.stringify(body),
      json: async () => body,
    }),
  })

test('keeps the provider error message (e.g. invalid OpenRouter key)', async () => {
  respond(401, { error: { message: 'No auth credentials found' } })
  await expect(translateText('Hello', 'prompt')).rejects.toThrow(
    'No auth credentials found',
  )
})

test('an OpenRouter error inside a 200 choice is an error, not a translation', async () => {
  respond(200, {
    choices: [
      {
        message: { content: 'tradução parc' },
        finish_reason: 'error',
        error: { code: 502, message: 'Provider disconnected' },
      },
    ],
  })
  await expect(translateText('Hello', 'prompt')).rejects.toThrow(
    'Provider disconnected',
  )
})

test('an OpenRouter top-level error in a 200 response keeps its message', async () => {
  respond(200, { error: { code: 502, message: 'Provider returned error' } })
  await expect(translateText('Hello', 'prompt')).rejects.toThrow(
    'Provider returned error',
  )
})

test('reasoning is turned off only for OpenRouter', async () => {
  const bodies: Record<string, unknown>[] = []
  Object.assign(globalThis, {
    fetch: async (_: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body))
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
      }
    },
  })
  const config = { apiKey: 'k', modelName: 'm' }
  const urls = [
    'https://openrouter.ai/api/v1',
    'https://OPENROUTER.AI/api/v1',
    'https://api.openai.com/v1',
    'https://proxy.example/v1?openrouter.ai',
  ]
  for (const baseURL of urls) {
    await translateWithOpenAICompatible(
      { ...config, baseURL },
      'Hi',
      'p',
      'openai-compatible',
    )
  }
  expect(bodies.map((b) => 'reasoning' in b)).toEqual([
    true,
    true,
    false,
    false,
  ])
  expect(bodies[0].reasoning).toEqual({ effort: 'none' })
})
