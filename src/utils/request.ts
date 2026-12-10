// OpenRouter sempre devolve usage.cost (US$); a OpenAI só os tokens
export interface Usage {
  total_tokens?: number
  cost?: number
}

export interface Translation {
  text: string
  usage?: Usage
}

interface ModelConfig {
  baseURL: string
  apiKey: string
  modelName: string
}

interface StorageData {
  selectedProvider?: string
  providerConfig?: ModelConfig
  // Legacy support
  selectedModel?: string
  ollamaConfig?: ModelConfig
  openaiConfig?: ModelConfig
}

type ProviderType = 'openai-compatible' | 'ollama'

// só a OpenRouter de verdade (nome do servidor, não um trecho qualquer da URL)
const isOpenRouter = (baseURL: string) => {
  try {
    return new URL(baseURL).hostname === 'openrouter.ai'
  } catch {
    return false
  }
}

// Chamada única a qualquer API no formato OpenAI (chat/completions)
export const translateWithOpenAICompatible = async (
  config: ModelConfig,
  text: string,
  prompt: string,
  provider: ProviderType,
): Promise<Translation> => {
  const providerName =
    provider === 'ollama' ? 'Ollama' : 'do provedor'

  try {
    console.log(`🚀 API ${providerName}: configuração da requisição`, {
      provider,
      baseURL: config.baseURL,
      modelName: config.modelName,
      hasApiKey: !!config.apiKey,
      textLength: text.length,
    })

    const requestBody = {
      model: config.modelName,
      messages: [
        { role: 'system', content: prompt },
        { role: 'user', content: text },
      ],
      temperature: 0.3,
      max_tokens: 1000,
      stream: false,
      // tradução de legenda não precisa raciocinar: o padrão do OpenRouter (medium) só
      // atrasa e cobra tokens de raciocínio; a OpenAI direta recusaria o campo
      ...(isOpenRouter(config.baseURL)
        ? { reasoning: { effort: 'none' } }
        : {}),
    }

    console.log(
      `📤 API ${providerName}: corpo da requisição`,
      JSON.stringify(requestBody, null, 2),
    )

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }

    // Ollama não usa chave de API
    if (provider !== 'ollama' && config.apiKey) {
      // espaço ou quebra de linha colados junto com a chave invalidam o cabeçalho
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`
    }

    const response = await fetch(`${config.baseURL}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
    })

    console.log(
      `📥 API ${providerName}: status da resposta`,
      response.status,
      response.statusText,
    )

    if (!response.ok) {
      const errorText = await response.text()
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`

      try {
        const errorData = JSON.parse(errorText)
        if (errorData.error?.message) {
          errorMessage = errorData.error.message
        } else if (errorData.error) {
          errorMessage =
            typeof errorData.error === 'string'
              ? errorData.error
              : JSON.stringify(errorData.error)
        }
      } catch (e) {
        // resposta não é JSON: usa o texto bruto
        errorMessage = errorText || errorMessage
      }

      if (provider === 'ollama') {
        if (response.status === 404) {
          errorMessage = `Modelo "${config.modelName}" não encontrado. Instale-o com: ollama pull ${config.modelName}`
        } else if (response.status === 500) {
          errorMessage = `Erro no servidor Ollama. Verifique se ele está rodando: ollama serve`
        }
      }
      if (response.status === 401) {
        errorMessage = `chave de API recusada (${errorMessage}). Confira se a chave foi copiada inteira e se não foi revogada.`
      }

      throw new Error(`Erro na API ${providerName}: ${errorMessage}`)
    }

    const data = await response.json()
    console.log(`✅ API ${providerName}: resposta recebida`, data)

    // OpenRouter pode devolver HTTP 200 com o erro no nível superior ou na choice
    if (data.error) {
      throw new Error(
        `Erro na API ${providerName}: ${data.error.message ?? JSON.stringify(data.error)}`,
      )
    }
    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      throw new Error(
        `Resposta inválida da API ${providerName}: faltam choices ou message`,
      )
    }

    const choice = data.choices[0]
    // OpenRouter: falha no meio da geração volta HTTP 200 com error na choice
    if (choice.error || choice.finish_reason === 'error') {
      throw new Error(
        `Erro na API ${providerName}: ${choice.error?.message ?? 'geração interrompida'}`,
      )
    }
    const result = choice.message.content || ''
    console.log('📝 Tradução:', result.substring(0, 100))

    return { text: result, usage: data.usage }
  } catch (error) {
    if (error instanceof Error) {
      throw error
    }
    throw new Error(`Falha na requisição à API ${providerName}: ${error}`)
  }
}

const getStorageData = (): Promise<StorageData> => {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      [
        'selectedProvider',
        'providerConfig',
        // Legacy keys
        'selectedModel',
        'ollamaConfig',
        'openaiConfig',
      ],
      (result) => {
        resolve(result as StorageData)
      },
    )
  })
}

const translateText = async (
  text: string,
  prompt: string,
): Promise<Translation> => {
  try {
    const storageData = await getStorageData()

    let provider: ProviderType
    let config: ModelConfig

    if (storageData.selectedProvider && storageData.providerConfig) {
      // formato atual
      let rawProvider = storageData.selectedProvider as string

      // tipos antigos de provedor
      if (rawProvider === 'openai' || rawProvider === 'zhipu') {
        provider = 'openai-compatible'
      } else {
        provider = rawProvider as ProviderType
      }

      config = storageData.providerConfig
    } else {
      // formato legado
      const selectedModel = storageData.selectedModel || 'openai'

      // tipos antigos de modelo
      if (selectedModel === 'openai' || selectedModel === 'zhipu') {
        provider = 'openai-compatible'
      } else {
        provider = selectedModel as ProviderType
      }

      if (selectedModel === 'ollama' && storageData.ollamaConfig) {
        config = storageData.ollamaConfig
      } else if (storageData.openaiConfig) {
        config = storageData.openaiConfig
      } else {
        throw new Error('No valid configuration found')
      }
    }

    console.log('🔧 Provedor:', provider, config.baseURL, config.modelName)

    const result = await translateWithOpenAICompatible(
      config,
      text,
      prompt,
      provider,
    )

    return result
  } catch (error) {
    console.error('Error translating text:', error)
    throw error
  }
}

export { translateText }
