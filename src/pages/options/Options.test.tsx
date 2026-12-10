import React from 'react'
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react'
import Options from './Options'

let store: Record<string, unknown>

beforeEach(async () => {
  store = {
    providerConfig: {
      apiKey: 'sk-or-old',
      baseURL: 'https://openrouter.ai/api/v1',
      modelName: 'anthropic/claude-haiku-5.5',
    },
  }
  Object.assign(globalThis, {
    chrome: {
      runtime: { lastError: undefined },
      storage: {
        local: {
          get: (keys: string[], cb: (r: object) => void) =>
            cb(Object.fromEntries(keys.map((k) => [k, store[k]]))),
          set: (obj: object, cb?: () => void) => {
            Object.assign(store, obj)
            cb?.()
          },
        },
      },
    },
  })
  // antd reads matchMedia, which jsdom lacks
  window.matchMedia ??= () =>
    ({
      matches: false,
      addListener() {},
      removeListener() {},
    } as unknown as MediaQueryList)
  render(<Options />)
  await screen.findByDisplayValue('sk-or-old') // stored config loaded
})

test('clicking a preset example saves it without carrying the old key to the new origin', async () => {
  fireEvent.click(await screen.findByText('OpenAI'))
  await waitFor(() =>
    expect(store.providerConfig).toMatchObject({
      baseURL: 'https://api.openai.com/v1',
      apiKey: '',
    }),
  )
})

test('switching provider back and forth does not carry the key to another origin', async () => {
  fireEvent.click(screen.getByText('Ollama (local)'))
  fireEvent.click(screen.getByText('Compatível com OpenAI'))
  await waitFor(() =>
    expect(store.providerConfig).toMatchObject({
      baseURL: 'https://api.openai.com/v1',
      apiKey: '',
    }),
  )
})

test('the test button reports an OpenRouter error returned with HTTP 200', async () => {
  Object.assign(globalThis, {
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: { content: 'parc' },
            finish_reason: 'error',
            error: { message: 'Provider disconnected' },
          },
        ],
      }),
    }),
  })
  fireEvent.click(screen.getByText('Testar conexão'))
  expect(await screen.findByText('Falha no teste')).toBeInTheDocument()
})

test('editing the base URL keeps the key on the same origin and drops it on another', async () => {
  const url = screen.getByDisplayValue('https://openrouter.ai/api/v1')
  fireEvent.change(url, { target: { value: 'https://openrouter.ai/api/v' } })
  await waitFor(() =>
    expect(store.providerConfig).toMatchObject({ apiKey: 'sk-or-old' }),
  )
  // same server, other scheme: another origin
  fireEvent.change(url, { target: { value: 'http://openrouter.ai/api/v1' } })
  await waitFor(() =>
    expect(store.providerConfig).toMatchObject({
      baseURL: 'http://openrouter.ai/api/v1',
      apiKey: '',
    }),
  )
  expect(
    screen.getByText(/Chave apagada porque o servidor mudou/),
  ).toBeInTheDocument()
})

// reopen the page with other stored settings
const reopen = async (settings: Record<string, unknown>) => {
  cleanup()
  Object.assign(store, settings)
  render(<Options />)
  await screen.findByDisplayValue('sk-or-old')
}

test('a cleared prompt stays empty when the page is reopened', async () => {
  await reopen({ prompt: '' })
  expect(screen.getByLabelText('Prompt')).toHaveValue('')
  expect(
    screen.getByText('Restaurar prompt padrão').closest('button'),
  ).toBeEnabled()
})

test('the connection test declares its English sample as English', async () => {
  const bodies: { messages: { content: string }[] }[] = []
  Object.assign(globalThis, {
    fetch: async (_: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body))
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'Hallo' } }] }),
      }
    },
  })
  await reopen({ sourceLang: 'fr', targetLang: 'de' })
  fireEvent.click(screen.getByText('Testar conexão'))
  await screen.findByText('Conexão OK')
  expect(bodies[0].messages[0].content).toMatch(
    /^Translate the following English .* into German\./,
  )
})
