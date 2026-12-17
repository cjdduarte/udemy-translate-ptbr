import React, { useEffect, useState, useCallback } from 'react'
import './index.scss'
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  Radio,
  Row,
  Select,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import {
  ApiOutlined,
  CheckCircleFilled,
  DeleteOutlined,
  GithubFilled,
  GlobalOutlined,
  LockOutlined,
  PlusOutlined,
  ThunderboltOutlined,
  TranslationOutlined,
} from '@ant-design/icons'
import { translateWithOpenAICompatible } from '../../utils/request'
import { DEFAULT_PROMPT } from '../../utils/defaults'
import {
  AUTO_SOURCE,
  DEFAULT_TARGET,
  FALLBACK_SOURCE,
  LANGUAGES,
  fillPrompt,
} from '../../utils/languages'

const LANGUAGE_OPTIONS = LANGUAGES.map((l) => ({
  value: l.code,
  label: l.label,
}))

interface DomConfig {
  domain: string
  selector: string
}

interface ModelConfig {
  apiKey: string
  baseURL: string
  modelName: string
}

// Provider types: OpenAI-compatible  or Ollama
type ProviderType = 'openai-compatible' | 'ollama'

interface ProviderPreset {
  name: string
  baseURL: string
  defaultModel: string
  requiresApiKey: boolean
  description: string
  examples?: Array<{
    name: string
    baseURL: string
    model: string
    description?: string
  }>
}

// Provider presets configuration
const PROVIDER_PRESETS: Record<ProviderType, ProviderPreset> = {
  'openai-compatible': {
    name: 'Compatível com OpenAI',
    baseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o',
    requiresApiKey: true,
    description: 'Qualquer API no formato da OpenAI: OpenRouter, OpenAI e outras.',
    examples: [
      {
        name: 'OpenRouter',
        baseURL: 'https://openrouter.ai/api/v1',
        model: 'anthropic/claude-haiku-5.5',
        description: 'Centenas de modelos com uma única chave',
      },
      {
        name: 'OpenAI',
        baseURL: 'https://api.openai.com/v1',
        model: 'gpt-4o',
        description: 'API oficial da OpenAI',
      },
    ],
  },
  ollama: {
    name: 'Ollama (local)',
    baseURL: 'https://localhost:11435/v1',
    defaultModel: 'qwen2:0.5b',
    requiresApiKey: false,
    description: 'Modelo rodando no seu computador, sem chave de API.',
  },
}

// origem (esquema + servidor + porta) de uma URL ainda sendo digitada; '' enquanto inválida
const originOf = (url: string): string => {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

const setItem = async (key: string, value: any): Promise<void> => {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set({ [key]: value }, () => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError)
      } else {
        resolve()
      }
    })
  })
}

const getItem = async (key: string): Promise<any> => {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get([key], (result) => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError)
      } else {
        resolve(result[key])
      }
    })
  })
}

const Options: React.FC = () => {
  const [prompt, setPrompt] = useState<string>(DEFAULT_PROMPT)
  const [domConfigs, setDomConfigs] = useState<DomConfig[]>([])
  const [sourceLang, setSourceLang] = useState(AUTO_SOURCE)
  const [targetLang, setTargetLang] = useState(DEFAULT_TARGET)
  const [selectedProvider, setSelectedProvider] =
    useState<ProviderType>('openai-compatible')
  const [providerConfig, setProviderConfig] = useState<ModelConfig>({
    apiKey: '',
    baseURL: PROVIDER_PRESETS['openai-compatible'].baseURL,
    modelName: PROVIDER_PRESETS['openai-compatible'].defaultModel,
  })
  const [testing, setTesting] = useState<boolean>(false)
  const [testResult, setTestResult] = useState<{
    success: boolean
    message: string
  } | null>(null)
  // a chave foi apagada por mudança de servidor: avisa no campo
  const [keyCleared, setKeyCleared] = useState(false)

  useEffect(() => {
    const init = async () => {
      const [
        storedPrompt,
        storedDomConfigs,
        storedSelectedProvider,
        storedProviderConfig,
        // Legacy support
        storedSelectedModel,
        storedOpenaiConfig,
        storedOllamaConfig,
        storedSourceLang,
        storedTargetLang,
      ] = await Promise.all([
        getItem('prompt'),
        getItem('domConfigs'),
        getItem('selectedProvider'),
        getItem('providerConfig'),
        // Legacy keys
        getItem('selectedModel'),
        getItem('openaiConfig'),
        getItem('ollamaConfig'),
        getItem('sourceLang'),
        getItem('targetLang'),
      ])

      // prompt apagado ('') é escolha do usuário: mostra vazio, não o padrão
      if (storedPrompt !== undefined) setPrompt(storedPrompt)
      if (storedDomConfigs) setDomConfigs(storedDomConfigs)
      if (storedSourceLang) setSourceLang(storedSourceLang)
      if (storedTargetLang) setTargetLang(storedTargetLang)

      // Migrate from legacy config
      if (storedSelectedProvider) {
        // tipos antigos de provedor viram 'openai-compatible'
        if (
          storedSelectedProvider === 'openai' ||
          storedSelectedProvider === 'zhipu'
        ) {
          setSelectedProvider('openai-compatible')
          await setItem('selectedProvider', 'openai-compatible')
        } else {
          setSelectedProvider(storedSelectedProvider)
        }
      } else if (storedSelectedModel) {
        // Migrate old selectedModel to selectedProvider
        if (
          storedSelectedModel === 'openai' ||
          storedSelectedModel === 'zhipu'
        ) {
          setSelectedProvider('openai-compatible')
          await setItem('selectedProvider', 'openai-compatible')
        } else {
          setSelectedProvider(storedSelectedModel as ProviderType)
          await setItem('selectedProvider', storedSelectedModel)
        }
      }

      if (storedProviderConfig) {
        setProviderConfig(storedProviderConfig)
      } else {
        // Migrate from legacy configs
        if (storedSelectedModel === 'openai' && storedOpenaiConfig) {
          setProviderConfig(storedOpenaiConfig)
          await setItem('providerConfig', storedOpenaiConfig)
        } else if (storedSelectedModel === 'zhipu' && storedOpenaiConfig) {
          // Zhipu também usava openaiConfig
          setProviderConfig(storedOpenaiConfig)
          await setItem('providerConfig', storedOpenaiConfig)
        } else if (storedSelectedModel === 'ollama' && storedOllamaConfig) {
          setProviderConfig(storedOllamaConfig)
          await setItem('providerConfig', storedOllamaConfig)
        }
      }
    }
    init()
  }, [])

  const handleAddConfig = useCallback(() => {
    setDomConfigs((prevConfigs) => [
      ...prevConfigs,
      { domain: '', selector: '' },
    ])
  }, [])

  const handleRemoveConfig = useCallback((index: number) => {
    setDomConfigs((prevConfigs) => {
      const newConfigs = prevConfigs.filter((_, i) => i !== index)
      setItem('domConfigs', newConfigs)
      return newConfigs
    })
  }, [])

  const handleConfigChange = useCallback(
    (index: number, field: keyof DomConfig, value: string) => {
      setDomConfigs((prevConfigs) => {
        const newConfigs = prevConfigs.map((config, i) =>
          i === index ? { ...config, [field]: value } : config,
        )
        setItem('domConfigs', newConfigs)
        return newConfigs
      })
    },
    [],
  )

  const handlePromptChange = useCallback((newPrompt: string) => {
    setPrompt(newPrompt)
    setItem('prompt', newPrompt)
  }, [])

  const handleProviderChange = useCallback(
    (newProvider: ProviderType) => {
      setSelectedProvider(newProvider)
      setItem('selectedProvider', newProvider)

      // Update config with provider preset
      const preset = PROVIDER_PRESETS[newProvider]
      const newConfig: ModelConfig = {
        // chave de outro serviço não deve ir para a nova origem
        apiKey:
          preset.baseURL === providerConfig.baseURL ? providerConfig.apiKey : '',
        baseURL: preset.baseURL,
        modelName: preset.defaultModel,
      }
      if (providerConfig.apiKey && !newConfig.apiKey) setKeyCleared(true)
      setProviderConfig(newConfig)
      setItem('providerConfig', newConfig)
    },
    [providerConfig],
  )

  const handleConfigUpdate = useCallback(
    (field: keyof ModelConfig, value: string) => {
      const newConfig = { ...providerConfig, [field]: value }
      // a URL é salva a cada tecla: a chave de uma origem não pode seguir para outra
      if (
        field === 'baseURL' &&
        providerConfig.apiKey &&
        originOf(value) !== originOf(providerConfig.baseURL)
      ) {
        newConfig.apiKey = ''
        setKeyCleared(true)
      }
      if (field === 'apiKey') setKeyCleared(false)
      setProviderConfig(newConfig)
      setItem('providerConfig', newConfig)
    },
    [providerConfig],
  )

  const testProviderConfig = useCallback(async () => {
    setTesting(true)
    setTestResult(null)

    try {
      const preset = PROVIDER_PRESETS[selectedProvider]
      console.log(`🧪 Testando ${preset.name}:`, {
        provider: selectedProvider,
        baseURL: providerConfig.baseURL,
        modelName: providerConfig.modelName,
        hasApiKey: !!providerConfig.apiKey,
      })

      // Ollama: confere /health antes do chat
      if (selectedProvider === 'ollama') {
        const healthUrl = providerConfig.baseURL.replace('/v1', '') + '/health'
        console.log('🏥 Verificando Ollama:', healthUrl)

        const healthResponse = await fetch(healthUrl, { method: 'GET' })
        console.log(
          '📥 Resposta do /health:',
          healthResponse.status,
          healthResponse.statusText,
        )

        if (!healthResponse.ok) {
          setTestResult({
            success: false,
            message: `Ollama indisponível (${healthResponse.status}). Verifique se:
1. o Ollama está rodando (ollama serve)
2. o proxy HTTPS está ativo (https://localhost:11435)
3. o certificado é confiável`,
          })
          return
        }
        console.log('✅ Ollama respondeu')
      }

      const { text: translatedText } = await translateWithOpenAICompatible(
        providerConfig,
        'Hello, how are you?',
        // a frase de teste é inglesa: a origem do teste é sempre inglês, qualquer que seja a escolhida
        fillPrompt(prompt, FALLBACK_SOURCE, targetLang),
        selectedProvider,
      )
      setTestResult({
        success: true,
        message: `Original: "Hello, how are you?"
Tradução: "${translatedText}"`,
      })
    } catch (error: any) {
      let errorMessage = error.message || 'Erro desconhecido'

      if (error.message.includes('Failed to fetch')) {
        if (selectedProvider === 'ollama') {
          errorMessage = `Não foi possível conectar ao Ollama. Verifique:
1. se o Ollama está rodando (ollama serve)
2. se o proxy HTTPS está ativo
3. se a Base URL está correta: ${providerConfig.baseURL}
4. se o navegador confia no certificado HTTPS`
        } else {
          errorMessage = `Não foi possível conectar à API. Verifique:
1. se a Base URL está correta: ${providerConfig.baseURL}
2. sua conexão de rede
3. se a chave de API é válida`
        }
      }

      setTestResult({
        success: false,
        message: errorMessage,
      })
    } finally {
      setTesting(false)
    }
  }, [selectedProvider, providerConfig, prompt, targetLang])

  const preset = PROVIDER_PRESETS[selectedProvider]

  return (
    <div className="options-page">
      <header className="options-header">
        <img src="/icon-128.png" alt="" />
        <div>
          <h1>Udemy Translate PT-BR</h1>
          <p>Tradução de legendas em tempo real com IA</p>
        </div>
      </header>

      <Form layout="vertical" requiredMark={false}>
        <Card
          className="options-card"
          title={
            <>
              <ApiOutlined /> Provedor de IA
            </>
          }
          extra={
            <Tooltip title="A chave fica salva só neste navegador">
              <LockOutlined />
            </Tooltip>
          }
        >
          <Form.Item label="Tipo de provedor" extra={preset.description}>
            <Radio.Group
              value={selectedProvider}
              onChange={(e) => handleProviderChange(e.target.value)}
              optionType="button"
              buttonStyle="solid"
              options={(Object.keys(PROVIDER_PRESETS) as ProviderType[]).map(
                (value) => ({ label: PROVIDER_PRESETS[value].name, value }),
              )}
            />
          </Form.Item>

          {preset.examples && (
            <Form.Item label="Atalhos">
              <div className="preset-grid">
                {preset.examples.map((example) => {
                  const active = providerConfig.baseURL === example.baseURL
                  return (
                    <button
                      type="button"
                      key={example.name}
                      className={`preset${active ? ' preset--active' : ''}`}
                      onClick={() => {
                        const newConfig = {
                          ...providerConfig,
                          baseURL: example.baseURL,
                          modelName: example.model,
                          // chave de outro serviço não deve ir para a nova origem
                          apiKey: active ? providerConfig.apiKey : '',
                        }
                        if (providerConfig.apiKey && !newConfig.apiKey) {
                          setKeyCleared(true)
                        }
                        setProviderConfig(newConfig)
                        setItem('providerConfig', newConfig)
                      }}
                    >
                      <span className="preset__name">
                        {example.name}
                        {active && <CheckCircleFilled />}
                      </span>
                      <span className="preset__desc">{example.description}</span>
                      <Tag>{example.model}</Tag>
                    </button>
                  )
                })}
              </div>
            </Form.Item>
          )}

          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item label="Modelo" htmlFor="modelName">
                <Input
                  id="modelName"
                  value={providerConfig.modelName}
                  onChange={(e) =>
                    handleConfigUpdate('modelName', e.target.value)
                  }
                  placeholder={`ex.: ${preset.defaultModel}`}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="URL base" htmlFor="baseURL">
                <Input
                  id="baseURL"
                  value={providerConfig.baseURL}
                  onChange={(e) => handleConfigUpdate('baseURL', e.target.value)}
                  placeholder={preset.baseURL}
                />
              </Form.Item>
            </Col>
          </Row>

          {preset.requiresApiKey && (
            <Form.Item
              label="Chave de API"
              htmlFor="apiKey"
              extra={
                keyCleared
                  ? 'Chave apagada porque o servidor mudou: cole a chave deste serviço.'
                  : undefined
              }
            >
              <Input.Password
                id="apiKey"
                value={providerConfig.apiKey}
                onChange={(e) => handleConfigUpdate('apiKey', e.target.value)}
                placeholder="Cole sua chave de API"
              />
            </Form.Item>
          )}

          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            onClick={testProviderConfig}
            loading={testing}
            disabled={
              !providerConfig.baseURL ||
              !providerConfig.modelName ||
              (preset.requiresApiKey && !providerConfig.apiKey)
            }
          >
            Testar conexão
          </Button>
          {testResult && (
            <Alert
              className="test-result"
              showIcon
              type={testResult.success ? 'success' : 'error'}
              message={testResult.success ? 'Conexão OK' : 'Falha no teste'}
              description={
                <span className="test-result__text">{testResult.message}</span>
              }
            />
          )}
        </Card>

        <Card
          className="options-card"
          title={
            <>
              <TranslationOutlined /> Tradução
            </>
          }
        >
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                label="Idioma de origem"
                htmlFor="sourceLang"
                extra="Automático detecta o idioma pelo texto da legenda; sem certeza, usa o último idioma detectado na aula ou, se não houver, inglês."
              >
                <Select
                  id="sourceLang"
                  value={sourceLang}
                  options={[
                    { value: AUTO_SOURCE, label: 'Automático (detecta pelo texto)' },
                    ...LANGUAGE_OPTIONS,
                  ]}
                  onChange={(value: string) => {
                    setSourceLang(value)
                    setItem('sourceLang', value)
                  }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                label="Idioma de destino"
                htmlFor="targetLang"
                extra="Legenda que já está neste idioma não é traduzida."
              >
                <Select
                  id="targetLang"
                  value={targetLang}
                  options={LANGUAGE_OPTIONS}
                  onChange={(value: string) => {
                    setTargetLang(value)
                    setItem('targetLang', value)
                  }}
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            label="Prompt"
            htmlFor="prompt"
            extra="Instrução enviada ao modelo junto com cada legenda. {source} e {target} viram os idiomas escolhidos acima."
          >
            <Input.TextArea
              id="prompt"
              value={prompt}
              onChange={(e) => handlePromptChange(e.target.value)}
              autoSize={{ minRows: 3, maxRows: 6 }}
            />
          </Form.Item>
          <Button
            type="link"
            className="link-button"
            disabled={prompt === DEFAULT_PROMPT}
            onClick={() => handlePromptChange(DEFAULT_PROMPT)}
          >
            Restaurar prompt padrão
          </Button>
        </Card>

        <Card
          className="options-card"
          title={
            <>
              <GlobalOutlined /> Sites
            </>
          }
        >
          <Typography.Paragraph type="secondary">
            A extensão só roda em páginas *.udemy.com e *.coursera.org e só age nas origens
            listadas, usando o seletor CSS para achar a legenda.
          </Typography.Paragraph>
          {domConfigs.map((config, index) => (
            <Row gutter={8} key={index} className="site-row" align="middle">
              <Col flex="2">
                <Input
                  addonBefore="Origem"
                  aria-label={`Origem do site ${index + 1}`}
                  placeholder="https://exemplo.com"
                  value={config.domain}
                  onChange={(e) =>
                    handleConfigChange(index, 'domain', e.target.value)
                  }
                />
              </Col>
              <Col flex="3">
                <Input
                  addonBefore="Seletor"
                  aria-label={`Seletor do site ${index + 1}`}
                  className="mono"
                  placeholder="seletor CSS da legenda"
                  value={config.selector}
                  onChange={(e) =>
                    handleConfigChange(index, 'selector', e.target.value)
                  }
                />
              </Col>
              <Col flex="none">
                <Tooltip title="Remover">
                  <Button
                    danger
                    type="text"
                    icon={<DeleteOutlined />}
                    aria-label="Remover site"
                    onClick={() => handleRemoveConfig(index)}
                  />
                </Tooltip>
              </Col>
            </Row>
          ))}
          <Button type="dashed" block icon={<PlusOutlined />} onClick={handleAddConfig}>
            Adicionar site
          </Button>
        </Card>
      </Form>

      <footer className="options-footer">
        <GithubFilled /> Código-fonte e problemas:{' '}
        <a
          href="https://github.com/cjdduarte/udemy-translate-ptbr"
          target="_blank"
          rel="noopener noreferrer"
        >
          cjdduarte/udemy-translate-ptbr
        </a>
      </footer>
    </div>
  )
}

export default Options
