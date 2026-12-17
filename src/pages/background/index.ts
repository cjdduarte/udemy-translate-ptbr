import { translateText, Usage } from '../../utils/request'
import {
  DEFAULT_PROMPT,
  DEFAULT_PROMPT_CONTEXT,
  OLD_DEFAULT_PROMPT,
} from '../../utils/defaults'
import {
  AUTO_SOURCE,
  DEFAULT_TARGET,
  FALLBACK_SOURCE,
  fillPrompt,
} from '../../utils/languages'

console.log('Background script initialized')

// atributo estável; as classes da Udemy mudam (captions-display--… virou captions-display-module--…)
const UDEMY_SELECTOR = '[data-purpose="captions-cue-text"]'
const OLD_UDEMY_SELECTOR = "div[class*='captions-display--captions-container']"
// Coursera: legenda nativa do <video> (padrão do player) ou, com estilo próprio ligado nas
// configurações do player, um <span> por frase dentro de data-testid="customCaptions"
const COURSERA_CONFIG = {
  domain: 'https://www.coursera.org',
  selector: 'video, [data-testid="customCaptions"] > div > span',
}
// seletores antigos trocados ao atualizar
const RENAMED_SELECTORS = new Map([
  [OLD_UDEMY_SELECTOR, UDEMY_SELECTOR],
  ['[data-testid="customCaptions"] > div > span', COURSERA_CONFIG.selector],
])

const DEFAULT_SETTINGS = {
  status: false,
  originFontColor: '#ffffff',
  translatedFontColor: '#ffff00',
  domConfigs: [
    {
      domain: 'https://www.udemy.com',
      selector: UDEMY_SELECTOR,
    },
    COURSERA_CONFIG,
  ],
  prompt: DEFAULT_PROMPT,
  promptContext: DEFAULT_PROMPT_CONTEXT,
  sourceLang: AUTO_SOURCE,
  targetLang: DEFAULT_TARGET,
  // legenda flutuante
  subtitlePosition: 'bottom',
  subtitleHeight: 120,
  isDraggable: true,
  // provedor de IA
  selectedProvider: 'openai-compatible',
  providerConfig: {
    apiKey: '',
    baseURL: 'https://openrouter.ai/api/v1',
    modelName: 'anthropic/claude-haiku-5.5',
  },
}

chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason === 'install') {
    console.log('First install')
    chrome.storage.local.set(DEFAULT_SETTINGS)
  } else if (reason === 'update') {
    chrome.storage.local.get(
      ['domConfigs', 'prompt'],
      ({ domConfigs, prompt }) => {
        const changes: Record<string, unknown> = {}
        if (Array.isArray(domConfigs)) {
          const configs = domConfigs.map((c) => ({
            ...c,
            selector: RENAMED_SELECTORS.get(c.selector) ?? c.selector,
          }))
          // Coursera entrou na 1.1.0: chega uma vez a quem vem da 1.0.x; removida depois, não volta
          if (
            previousVersion?.startsWith('1.0.') &&
            !configs.some((c) => c.domain === COURSERA_CONFIG.domain)
          ) {
            configs.push(COURSERA_CONFIG)
          }
          changes.domConfigs = configs
        }
        // prompt padrão antigo (inglês → pt-BR fixo) vira o modelo com {source}/{target}
        if (prompt === OLD_DEFAULT_PROMPT) changes.prompt = DEFAULT_PROMPT
        chrome.storage.local.set(changes)
      },
    )
  }
})

const getStorageData = (): Promise<any> =>
  new Promise((resolve) => chrome.storage.local.get(null, resolve))

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'TRANSLATE_TEXT') {
    handleTranslationRequest(request, sendResponse)
    return true // Indicates an asynchronous response
  }
})

const handleTranslationRequest = async (
  request: any,
  sendResponse: (response: any) => void,
) => {
  // source: idioma da legenda, já resolvido pelo script da página (detectado ou fixo)
  const { text, source = FALLBACK_SOURCE } = request

  try {
    const storageData = await getStorageData()
    const {
      status,
      prompt,
      promptContext,
      targetLang = DEFAULT_TARGET,
      selectedProvider,
      providerConfig,
      selectedModel,
      ollamaConfig,
      openaiConfig,
    } = storageData

    if (!status) {
      throw new Error('Translation is currently disabled')
    }

    if (
      !isConfigValid(
        selectedProvider,
        providerConfig,
        selectedModel,
        ollamaConfig,
        openaiConfig,
      )
    ) {
      throw new Error(
        'Configuração da API incompleta. Verifique a chave de API, a Base URL e o nome do modelo.',
      )
    }

    // instrução fixa + contexto da aula no system (iguais entre legendas), legenda no user
    const instruction = fillPrompt(prompt, source, targetLang)
    const context = (promptContext ?? DEFAULT_PROMPT_CONTEXT).trim()
    const system = context
      ? `${instruction}\n\nContext: ${context}`
      : instruction
    const { text: translated, usage } = await translateText(text, system)
    console.log('Translation response:', translated)
    sendResponse({ type: 'TRANSLATED_TEXT', translatedText: translated })
    addUsage(usage)
  } catch (error: any) {
    sendResponse({ type: 'TRANSLATION_ERROR', error: error.message })
  }
}

// totais da sessão: storage.session e o título do ícone zeram ao fechar o Chrome ou recarregar a extensão
let usageQueue = Promise.resolve()
const addUsage = (usage?: Usage) => {
  // fila: respostas simultâneas não podem sobrescrever a soma uma da outra
  usageQueue = usageQueue
    .then(async () => {
      const { usageTotals: t = { requests: 0, tokens: 0, cost: 0 } } =
        await chrome.storage.session.get('usageTotals')
      t.requests += 1
      t.tokens += usage?.total_tokens ?? 0
      t.cost += usage?.cost ?? 0
      await chrome.storage.session.set({ usageTotals: t })
      const cost = t.cost > 0 ? ` · US$ ${t.cost.toFixed(4)}` : ''
      await chrome.action.setTitle({
        title: `Udemy Translate PT-BR\nSessão: ${
          t.requests
        } legendas · ${t.tokens.toLocaleString('pt-BR')} tokens${cost}`,
      })
    })
    // uma falha (storage/título) não pode travar as somas seguintes
    .catch((error) => console.error('Error updating usage:', error))
}

const isConfigValid = (
  selectedProvider: string | undefined,
  providerConfig: any,
  selectedModel: string | undefined,
  ollamaConfig: any,
  openaiConfig: any,
): boolean => {
  if (selectedProvider && providerConfig) {
    let provider = selectedProvider
    if (provider === 'openai' || provider === 'zhipu') {
      provider = 'openai-compatible'
    }

    if (provider === 'openai-compatible') {
      return !!(
        providerConfig?.apiKey &&
        providerConfig?.baseURL &&
        providerConfig?.modelName &&
        providerConfig.apiKey.trim() !== '' &&
        providerConfig.baseURL.trim() !== '' &&
        providerConfig.modelName.trim() !== ''
      )
    } else if (provider === 'ollama') {
      return !!(
        providerConfig?.baseURL &&
        providerConfig?.modelName &&
        providerConfig.baseURL.trim() !== '' &&
        providerConfig.modelName.trim() !== ''
      )
    }
  }

  if (selectedModel === 'openai') {
    return !!(
      openaiConfig?.apiKey &&
      openaiConfig?.baseURL &&
      openaiConfig?.modelName &&
      openaiConfig.apiKey.trim() !== '' &&
      openaiConfig.baseURL.trim() !== '' &&
      openaiConfig.modelName.trim() !== ''
    )
  } else if (selectedModel === 'ollama') {
    return !!(
      ollamaConfig?.baseURL &&
      ollamaConfig?.modelName &&
      ollamaConfig.baseURL.trim() !== '' &&
      ollamaConfig.modelName.trim() !== ''
    )
  }

  return false
}
