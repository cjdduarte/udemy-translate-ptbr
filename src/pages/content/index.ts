import debounce from 'lodash/debounce'
import {
  AUTO_SOURCE,
  DEFAULT_TARGET,
  FALLBACK_SOURCE,
  baseLanguage,
  sameLanguage,
} from '../../utils/languages'
import { UdemyCaption, udemyCaptions, vttToSrt, vttToTxt } from './captions'

interface StorageData {
  status: boolean
  domConfigs: DomConfig[]
  originFontColor?: string
  translatedFontColor?: string
  showOriginal?: boolean
  sourceLang?: string
  targetLang?: string
  subtitlePosition?: 'bottom' | 'top' | 'center'
  subtitleCenterX?: number
  subtitleY?: number
  subtitleHeight?: number
  isDraggable?: boolean
}

interface DomConfig {
  domain: string
  selector: string
}

type MenuItem = { label: string; action?: () => void }

const TOGGLE_ID = 'udemy-translate-toggle'
const MENU_ID = 'udemy-translate-menu'
const UDEMY_CAPTIONS_BUTTON = '[data-purpose="captions-dropdown-button"]'
// marca todo elemento que a extensão insere na página (legenda, menu, botão PT)
const UI_MARK = 'data-udemy-translate'
const UI_SELECTOR = `[${UI_MARK}]`

const isValidSelector = (selector: string) => {
  try {
    document.querySelector(selector)
    return !!selector.trim()
  } catch {
    return false
  }
}

// <video> no seletor: legenda nativa (WebVTT, desenhada em ::cue), que só existe nas faixas, não no DOM
const captionText = (element: Element) => {
  if (!(element instanceof HTMLVideoElement)) {
    return element.textContent?.trim() ?? ''
  }
  const track = Array.from(element.textTracks).find(
    (t) =>
      (t.kind === 'captions' || t.kind === 'subtitles') &&
      t.mode !== 'disabled',
  )
  return Array.from(track?.activeCues ?? [])
    .map((cue) => (cue as VTTCue).text.replace(/<[^>]*>/g, ''))
    .join('\n')
    .trim()
}

// tradução guardada por idioma de origem + texto (2 chamadas: consulta e pedido)
const cacheKey = (source: string, text: string) =>
  `${baseLanguage(source)}\n${text}`

const CONFIG = {
  DEFAULT_ORIGIN_FONT_COLOR: 'white',
  DEFAULT_TRANSLATED_FONT_COLOR: 'yellow',
  // usado até a primeira legenda da Udemy ser lida
  FALLBACK_CAPTION_CSS:
    'font-size: 24px; background-color: rgba(0, 0, 0, 0.75); padding: 2px 8px;',
  CHECK_INTERVAL: 300, // ms
  DEFAULT_SUBTITLE_POSITION: 'bottom' as const,
  DEFAULT_SUBTITLE_HEIGHT: 120,
  DEFAULT_DRAGGABLE: true,
}

class TranslationManager {
  private isActive: boolean = !document.hidden
  private intervalId: number | null = null
  private lastSubtitleContent: string = ''
  private lastSubtitleTimestamp: number = 0
  private translationCache: Map<string, string> = new Map()
  private subtitleTimeout: number | null = null
  private floatingSubtitle: HTMLElement | null = null
  private isDragging: boolean = false
  private mutationObserver: MutationObserver | null = null
  private inFlight: Set<string> = new Set()
  // estilo da legenda da Udemy, copiado para a tradução ficar igual
  private captionStyle: Record<string, string> = {}
  // estado do interruptor, espelhado no botão da barra do player
  private enabled: boolean = false
  private domainAllowed: boolean = false
  private toggleTimer: number | undefined
  // último idioma detectado com segurança nesta aba (frases curtas não dão certeza)
  private detectedSource: string | undefined

  public async start() {
    console.log('TranslationManager starting...')
    this.cleanupAllSubtitles()
    await this.initialize()
    this.registerEventListeners()
    this.ensureToggleButton()
    // a Udemy recria a barra do player (troca de aula, tela cheia)
    this.toggleTimer = window.setInterval(this.ensureToggleButton, 1000)
    console.log('TranslationManager started')
  }

  private cleanupAllSubtitles() {
    const allFloatingSubtitles = document.querySelectorAll(
      '.udemy-translate-floating-subtitle',
    )
    allFloatingSubtitles.forEach((subtitle) => {
      console.log('🧹 Cleaning up old subtitle container')
      subtitle.remove()
    })
    document.getElementById(TOGGLE_ID)?.remove()
  }

  private registerEventListeners() {
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'local') {
        this.handleStorageChange(changes)
      }
    })

    document.addEventListener('visibilitychange', () => {
      this.handleVisibilityChange()
    })
  }

  private async initialize() {
    try {
      const { status, domConfigs } = await this.getStorageData()
      this.enabled = !!status
      this.domainAllowed = !!this.isDomainAllowed(domConfigs)
      if (status && this.isDomainAllowed(domConfigs)) {
        console.log('Initial setup: Starting translation')
        this.startTranslation()
      } else {
        console.log(
          'Initial setup: Translation not enabled or domain not allowed',
        )
      }
    } catch (error) {
      console.error('Initial setup error:', error)
    }
  }

  // botão "PT" na barra do player: antes do CC (Udemy) ou da engrenagem, onde ficam as legendas (Coursera)
  private ensureToggleButton = () => {
    if (!chrome.runtime?.id) {
      // extensão recarregada: o botão deste script órfão não funciona mais
      document.getElementById(TOGGLE_ID)?.remove()
      clearInterval(this.toggleTimer)
      return
    }
    // fora das origens de "Sites" a extensão não traduz: sem botão
    if (!this.domainAllowed) {
      document.getElementById(TOGGLE_ID)?.remove()
      return
    }
    let button = document.getElementById(TOGGLE_ID)
    if (!button) {
      const captions = document.querySelector(
        `${UDEMY_CAPTIONS_BUTTON}, [data-testid="videoSettingsMenuButton"]`,
      )
      if (!captions) return
      const fullscreen = document.querySelector(
        '[data-purpose="fullscreen-toggle-button"], [data-testid="fullscreenToggle"]',
      )
      // sobe até o nó que é filho direto da barra (a que também contém a tela cheia)
      let slot: Element = captions
      while (
        fullscreen &&
        slot.parentElement &&
        !slot.parentElement.contains(fullscreen)
      ) {
        slot = slot.parentElement
      }
      button = document.createElement('button')
      button.id = TOGGLE_ID
      button.setAttribute(UI_MARK, '')
      button.setAttribute('type', 'button')
      button.className = captions.className
      button.textContent = 'PT'
      // só as classes copiadas do CC deixavam o "PT" colado nele: geometria própria. À esquerda
      // o botão anterior já traz sobra (~18px no player real): sem espaço nosso desse lado e um
      // recuo, para ficar ~igual à direita e ao espaço entre os outros ícones
      button.style.cssText = `
        color: #fff;
        font-weight: bold;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: auto;
        min-width: 0;
        padding: 0 0.8rem 0 0;
        margin: 0 0.4rem 0 -0.5rem;
      `
      button.addEventListener('click', (event) => {
        event.stopPropagation()
        // só clique real do usuário: um script da página não pode religar a tradução (custo)
        if (!event.isTrusted || !chrome.runtime?.id) return
        chrome.storage.local.set({ status: !this.enabled })
      })
      // download da legenda usa a API da Udemy (inclusive Udemy Business): só no player dela
      if (captions.matches(UDEMY_CAPTIONS_BUTTON)) {
        button.dataset.captionDownload = ''
        button.addEventListener('contextmenu', (event) => {
          event.preventDefault()
          event.stopPropagation()
          this.showCaptionDownloads(event.clientX, event.clientY)
        })
      }
      slot.parentElement!.insertBefore(button, slot)
    }
    button.style.opacity = this.enabled ? '1' : '0.5'
    button.title =
      (this.enabled
        ? 'Tradução ligada (clique para desligar)'
        : 'Tradução desligada (clique para ligar)') +
      (button.dataset.captionDownload !== undefined
        ? '\nBotão direito: baixar a legenda original'
        : '')
    button.setAttribute('aria-pressed', String(this.enabled))
  }

  private async getStorageData(): Promise<StorageData> {
    return new Promise((resolve, reject) => {
      if (!chrome.runtime?.id) {
        reject(new Error('Extension context invalidated'))
        return
      }
      chrome.storage.local.get(null, (result) => {
        chrome.runtime.lastError
          ? reject(chrome.runtime.lastError)
          : resolve(result as StorageData)
      })
    })
  }

  private isDomainAllowed(domConfigs: DomConfig[]): DomConfig | undefined {
    const currentDomain = window.location.origin
    return domConfigs?.find((config) => currentDomain === config.domain)
  }

  private startTranslation() {
    this.getStorageData()
      .then(({ domConfigs }) => {
        const matchedConfig = this.isDomainAllowed(domConfigs)
        if (!matchedConfig) return
        // seletor vazio/inválido (linha de "Sites" sendo editada): não esconde nem observa nada
        if (!isValidSelector(matchedConfig.selector)) {
          console.error('❌ Invalid selector:', matchedConfig.selector)
          this.stopTranslation()
          return
        }
        this.createHideOriginalSubtitleStyle(matchedConfig.selector)
        this.setupMutationObserver(matchedConfig.selector)
        if (this.intervalId !== null) clearInterval(this.intervalId)
        this.intervalId = window.setInterval(
          () => this.checkAndTranslate(),
          CONFIG.CHECK_INTERVAL,
        )
      })
      .catch((error) => {
        console.error('Error in startTranslation:', error)
      })
  }

  private stopTranslation() {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
    if (this.mutationObserver) {
      this.mutationObserver.disconnect()
      this.mutationObserver = null
    }
    // uma verificação agendada (debounce) não pode rodar depois de parar
    this.checkAndTranslate.cancel()
    this.cleanupSubtitles()
    this.showOriginalSubtitle()
    // respostas pendentes deixam de corresponder à legenda atual
    this.lastSubtitleContent = ''
  }

  private checkAndTranslate = debounce(async () => {
    if (!this.isActive) {
      return
    }

    try {
      const { status, domConfigs, sourceLang, targetLang } =
        await this.getStorageData()

      if (!status) {
        return
      }

      const matchedConfig = this.isDomainAllowed(domConfigs)

      if (matchedConfig) {
        console.log(
          '🔍 Using selector:',
          JSON.stringify(matchedConfig.selector),
        )

        let rootElements: NodeListOf<Element>
        try {
          rootElements = document.querySelectorAll(matchedConfig.selector)
          console.log('📊 Found elements:', rootElements.length)
        } catch (error) {
          console.error(
            '❌ Invalid selector in checkAndTranslate:',
            matchedConfig.selector,
            error,
          )
          return
        }

        // a interface da extensão nunca é fonte: nem a legenda/menu/botão, nem um elemento que os
        // contenha (seletor amplo como "div" ou "body" a retraduziria em laço)
        const withText = Array.from(rootElements).filter(
          (element) =>
            captionText(element) &&
            !element.closest(UI_SELECTOR) &&
            !element.querySelector(UI_SELECTOR),
        )

        if (withText.length === 0) {
          // legenda sumiu (CC desligado, pausa entre falas): respostas e novas tentativas
          // pendentes deixam de valer para ela
          this.lastSubtitleContent = ''
        } else {
          // com vários elementos, o último é a legenda atual
          const captionElement = withText[withText.length - 1]
          const currentText = captionText(captionElement)
          const currentTimestamp = Date.now()

          const isNewContent = currentText !== this.lastSubtitleContent
          const isSignificantTimeGap =
            currentTimestamp - this.lastSubtitleTimestamp > 1000

          if (currentText && (isNewContent || isSignificantTimeGap)) {
            console.log('🎯 New subtitle detected:', currentText)
            console.log(
              '📅 Time since last:',
              currentTimestamp - this.lastSubtitleTimestamp,
              'ms',
            )
            this.lastSubtitleContent = currentText
            this.lastSubtitleTimestamp = currentTimestamp
            const cs = getComputedStyle(captionElement)
            // o <video> não tem estilo de legenda: fica o fallback
            this.captionStyle =
              captionElement instanceof HTMLVideoElement
                ? {}
                : Object.fromEntries(
                    [
                      'font-family',
                      'font-size',
                      'font-weight',
                      'line-height',
                      'padding',
                      'opacity',
                      'background-color',
                      // largura máxima (30em na Udemy), alinhamento e quebras iguais aos da original
                      'max-width',
                      'text-align',
                      'white-space',
                    ].map((p) => [p, cs.getPropertyValue(p)]),
                  )
            const source = await this.resolveSource(currentText, sourceLang)
            // a detecção é assíncrona: outra legenda pode ter chegado nesse meio tempo
            if (currentText !== this.lastSubtitleContent) return
            if (sameLanguage(source, targetLang ?? DEFAULT_TARGET)) {
              // legenda já no idioma de destino: fica a da Udemy, sem chamada à API
              this.cleanupSubtitles()
              this.showOriginalSubtitle()
              return
            }
            this.createHideOriginalSubtitleStyle(matchedConfig.selector)
            // passado 1 s só reexibe o que já está em cache; pedido novo só para legenda nova
            if (
              isNewContent ||
              this.translationCache.has(cacheKey(source, currentText))
            ) {
              this.translateText(currentText, source)
            }
          }
        }
      }
    } catch (error) {
      // extensão recarregada: este script ficou órfão e não traduz mais
      if (!chrome.runtime?.id) return this.stopTranslation()
      console.error('Error in checkAndTranslate:', error)
    }
  }, 100)

  // idioma da legenda: fixo nas opções ou detectado no próprio texto (chrome.i18n: local, sem custo)
  private async resolveSource(text: string, sourceLang = AUTO_SOURCE) {
    if (sourceLang !== AUTO_SOURCE) return sourceLang
    const { isReliable, languages } = await chrome.i18n.detectLanguage(text)
    const detected = languages[0]?.language
    if (isReliable && detected && detected !== 'und') {
      this.detectedSource = detected
      console.log('🌐 Idioma detectado:', detected)
    }
    // sem certeza: último idioma confiável desta aba, senão o de reserva
    return this.detectedSource ?? FALLBACK_SOURCE
  }

  private setupMutationObserver(selector: string) {
    if (this.mutationObserver) {
      this.mutationObserver.disconnect()
      this.mutationObserver = null
    }

    this.mutationObserver = new MutationObserver((mutations) => {
      let hasSubtitleChange = false

      mutations.forEach((mutation) => {
        if (
          mutation.type === 'childList' ||
          mutation.type === 'characterData'
        ) {
          const target = mutation.target as Element

          if (target.matches && target.matches(selector)) {
            hasSubtitleChange = true
          }

          if (target.querySelector && target.querySelector(selector)) {
            hasSubtitleChange = true
          }
        }
      })

      if (hasSubtitleChange) {
        console.log('🔄 MutationObserver detected subtitle change')
        this.checkAndTranslate()
      }
    })

    this.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      characterDataOldValue: false,
    })

    console.log('👁️ MutationObserver setup for selector:', selector)
  }

  // source: idioma da legenda; attempt: novas tentativas enquanto o service worker acorda, no máximo 3
  private async translateText(text: string, source: string, attempt = 0) {
    // a mesma frase vinda de outro idioma é outro pedido (ex.: "Gift" em inglês ou alemão)
    const key = cacheKey(source, text)
    if (!text.trim() || this.inFlight.has(key)) return

    if (this.translationCache.has(key)) {
      const translatedText = this.translationCache.get(key)!
      console.log('📋 Using cached translation:', text, '->', translatedText)
      this.updateSubtitle(text, translatedText)
      return
    }

    this.inFlight.add(key)
    // uma troca de prompt/modelo/idioma durante o pedido troca o cache; a resposta antiga fica no
    // antigo e não aparece na tela (a configuração nova pode até ter devolvido a legenda à Udemy)
    const cache = this.translationCache
    const stillCurrent = () =>
      cache === this.translationCache && text === this.lastSubtitleContent
    try {
      const sendMessagePromise = new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          {
            type: 'TRANSLATE_TEXT',
            text,
            source,
          },
          (response) => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError)
              return
            }
            resolve(response)
          },
        )
      })

      const response = (await sendMessagePromise) as any

      if (response && response.type === 'TRANSLATED_TEXT') {
        let translatedText = response.translatedText.split('@@@')[0].trim()
        translatedText = translatedText.replace(/\n/g, ' ').trim()

        cache.set(key, translatedText)
        // a resposta pode chegar depois que a legenda ou a configuração já mudou
        if (stillCurrent()) {
          this.updateSubtitle(text, translatedText)
        }
      } else if (response && response.type === 'TRANSLATION_ERROR') {
        console.error('Translation failed:', response.error)
        if (stillCurrent()) {
          this.updateSubtitle(text, `⚠ ${response.error}`)
        }
      }
    } catch (error) {
      // extensão recarregada: script órfão para sem registrar erro
      if (!chrome.runtime?.id) return this.stopTranslation()
      console.error('Error sending translation request:', error)
      if (
        attempt < 3 &&
        (error as Error)?.message?.includes('Could not establish connection')
      ) {
        // service worker ainda acordando: tenta de novo só se a legenda ainda for esta e a tradução seguir ativa
        setTimeout(() => {
          if (this.intervalId !== null && stillCurrent()) {
            this.translateText(text, source, attempt + 1)
          }
        }, 2000)
      }
    } finally {
      this.inFlight.delete(key)
    }
  }

  // chamado só com seletor já validado (startTranslation)
  private createHideOriginalSubtitleStyle(selector: string) {
    const styleId = 'hide-original-subtitle-style'
    let style = document.getElementById(styleId) as HTMLStyleElement | null

    if (!style) {
      style = document.createElement('style')
      style.id = styleId
      document.head.appendChild(style)
    }

    // a interface da extensão nunca é escondida, mesmo com seletor amplo; do <video> só a legenda nativa
    style.textContent = `
      :is(${selector}):not(video, ${UI_SELECTOR}, ${UI_SELECTOR} *) {
        display: none !important;
      }
      video:is(${selector})::cue {
        visibility: hidden !important;
      }
    `
  }

  private showOriginalSubtitle() {
    const styleElement = document.getElementById('hide-original-subtitle-style')
    if (styleElement) {
      styleElement.remove()
    }
  }

  private updateSubtitle(originalText: string, translatedText: string) {
    console.log('🔥translation:', originalText, '->', translatedText)

    this.getStorageData()
      .then((items: StorageData) => {
        this.createOrUpdateFloatingSubtitle(originalText, translatedText, items)
      })
      .catch((error) => {
        console.error('Error getting storage data:', error)
      })
  }

  private createOrUpdateFloatingSubtitle(
    originalText: string,
    translatedText: string,
    items: StorageData,
  ) {
    // remove caixas antigas que tenham sobrado (ex.: recarga do script)
    const existingContainers = document.querySelectorAll(
      '.udemy-translate-floating-subtitle',
    )
    existingContainers.forEach((container) => {
      if (container !== this.floatingSubtitle) {
        container.remove()
      }
    })

    if (!this.floatingSubtitle) {
      const existingContainer = document.getElementById(
        'udemy-translate-floating-subtitle',
      ) as HTMLElement | null

      if (existingContainer) {
        this.floatingSubtitle = existingContainer
      } else {
        this.floatingSubtitle = this.createFloatingSubtitleContainer(items)
      }
    }

    // em tela cheia só a subárvore do elemento fullscreen é exibida
    const host = document.fullscreenElement || document.body
    if (this.floatingSubtitle.parentElement !== host) {
      host.appendChild(this.floatingSubtitle)
    }

    this.updateFloatingSubtitleContent(
      originalText,
      translatedText,
      items,
      this.floatingSubtitle,
    )
    this.placeSubtitle(this.floatingSubtitle, items)

    if (this.subtitleTimeout !== null) {
      clearTimeout(this.subtitleTimeout)
    }

    this.subtitleTimeout = window.setTimeout(() => {
      if (this.floatingSubtitle) {
        this.floatingSubtitle.style.display = 'none'
      }
      this.subtitleTimeout = null
    }, 3000)
  }

  private createFloatingSubtitleContainer(items: StorageData): HTMLElement {
    const container = document.createElement('div')
    container.className = 'udemy-translate-floating-subtitle'
    container.id = 'udemy-translate-floating-subtitle'
    container.setAttribute(UI_MARK, '')

    const isDraggable = items.isDraggable ?? CONFIG.DEFAULT_DRAGGABLE

    // caixa invisível só posiciona: left/top é o centro horizontal (placeSubtitle),
    // a largura vem do texto; o clique passa para o player, exceto sobre o texto
    container.style.cssText = `
      position: fixed;
      transform: translateX(-50%);
      width: max-content;
      max-width: 100vw;
      z-index: 2147483647;
      cursor: ${isDraggable ? 'move' : 'default'};
      user-select: none;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      align-items: center;
    `

    if (isDraggable) {
      this.addDragFunctionality(container)
    }

    this.addContextMenu(container)

    return container
  }

  // posição salva ou predefinida, sempre dentro da janela atual
  // (tela cheia, janela redimensionada, posição salva em tela maior)
  private placeSubtitle(container: HTMLElement, items: StorageData) {
    // arrastando: a posição é a do mouse, mas uma legenda que cresceu ainda precisa caber
    if (this.isDragging) {
      this.moveSubtitle(container, container.offsetLeft, container.offsetTop)
      return
    }
    const preset = this.calculateInitialPosition(
      items.subtitlePosition || CONFIG.DEFAULT_SUBTITLE_POSITION,
      items.subtitleHeight || CONFIG.DEFAULT_SUBTITLE_HEIGHT,
    )
    this.moveSubtitle(
      container,
      items.subtitleCenterX ?? preset.x,
      items.subtitleY ?? preset.y,
    )
  }

  // left é o centro: metade da largura de cada lado
  private moveSubtitle(container: HTMLElement, x: number, y: number) {
    const half = container.offsetWidth / 2
    const maxY = window.innerHeight - container.offsetHeight
    container.style.left = `${Math.max(half, Math.min(x, window.innerWidth - half))}px`
    container.style.top = `${Math.max(0, Math.min(y, maxY))}px`
  }

  private calculateInitialPosition(
    position: string,
    height: number,
  ): { x: number; y: number } {
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight

    switch (position) {
      case 'top':
        return {
          x: viewportWidth / 2,
          y: 50,
        }
      case 'center':
        return {
          x: viewportWidth / 2,
          y: (viewportHeight - height) / 2,
        }
      case 'bottom':
      default:
        return {
          x: viewportWidth / 2,
          y: viewportHeight - height - 100,
        }
    }
  }

  private updateFloatingSubtitleContent(
    originalText: string,
    translatedText: string,
    items: StorageData,
    container: HTMLElement,
  ) {
    container.innerHTML = ''
    container.style.display = 'flex'

    const line = (className: string, color: string, text: string) => {
      const el = document.createElement('div')
      el.className = className
      el.style.cssText = `${CONFIG.FALLBACK_CAPTION_CSS} color: ${color}; pointer-events: auto;`
      // valores vazios ou fundo transparente mantêm o fallback
      for (const [property, value] of Object.entries(this.captionStyle)) {
        if (value && value !== 'rgba(0, 0, 0, 0)') {
          el.style.setProperty(property, value)
        }
      }
      el.textContent = text
      container.appendChild(el)
    }

    if (items.showOriginal) {
      line(
        'original-subtitle',
        items.originFontColor || CONFIG.DEFAULT_ORIGIN_FONT_COLOR,
        originalText,
      )
    }
    line(
      'translated-subtitle',
      items.translatedFontColor || CONFIG.DEFAULT_TRANSLATED_FONT_COLOR,
      translatedText,
    )
  }

  private addDragFunctionality(container: HTMLElement) {
    let startX = 0
    let startY = 0
    let initialX = 0
    let initialY = 0

    let moved = false

    const handleMouseDown = (e: MouseEvent) => {
      // só o botão esquerdo arrasta; o direito abre o menu de posição
      if (e.button !== 0) return
      this.isDragging = true
      moved = false
      startX = e.clientX
      startY = e.clientY
      initialX = container.offsetLeft
      initialY = container.offsetTop

      container.style.cursor = 'grabbing'

      document.addEventListener('mousemove', handleMouseMove)
      document.addEventListener('mouseup', handleMouseUp)
      e.preventDefault()
    }

    const handleMouseMove = (e: MouseEvent) => {
      if (!this.isDragging) return

      const deltaX = e.clientX - startX
      const deltaY = e.clientY - startY

      moved = true
      this.moveSubtitle(container, initialX + deltaX, initialY + deltaY)
    }

    const handleMouseUp = () => {
      if (this.isDragging) {
        this.isDragging = false
        container.style.cursor = 'move'

        // clique sem arrastar não fixa posição: a predefinida segue acompanhando a janela
        if (moved) {
          this.saveSubtitlePosition(container.offsetLeft, container.offsetTop)
        }

        document.removeEventListener('mousemove', handleMouseMove)
        document.removeEventListener('mouseup', handleMouseUp)
      }
    }

    container.addEventListener('mousedown', handleMouseDown)
  }

  private addContextMenu(container: HTMLElement) {
    container.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      this.showMenu(
        e.clientX,
        e.clientY,
        'Posição da legenda',
        [
          { label: 'Topo', value: 'top' },
          { label: 'Centro', value: 'center' },
          { label: 'Rodapé', value: 'bottom' },
          { label: 'Redefinir posição', value: 'reset' },
        ].map((pos) => ({
          label: pos.label,
          action: () => this.handlePositionChange(pos.value),
        })),
      )
    })
  }

  // legenda original completa da aula (inclusive a automática), sem passar pelo modelo
  private async showCaptionDownloads(x: number, y: number) {
    let items: MenuItem[]
    try {
      const captions = await udemyCaptions()
      items = captions.length
        ? captions.flatMap((caption) =>
            (['srt', 'txt'] as const).map((ext) => ({
              label: `Baixar ${ext.toUpperCase()}: ${caption.video_label}`,
              action: () => this.downloadCaption(caption, ext),
            })),
          )
        : [{ label: 'Esta aula não tem legenda' }]
    } catch (error) {
      console.error('Caption list error:', error)
      items = [{ label: 'Não foi possível buscar as legendas' }]
    }
    this.showMenu(x, y, 'Baixar legenda', items)
  }

  private async downloadCaption(caption: UdemyCaption, ext: 'srt' | 'txt') {
    try {
      const response = await fetch(caption.url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const vtt = await response.text()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(
        new Blob([ext === 'srt' ? vttToSrt(vtt) : vttToTxt(vtt)], {
          type: 'text/plain;charset=utf-8',
        }),
      )
      link.download = `${caption.title.replace(/\.vtt$/i, '')}.${caption.locale_id}.${ext}`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    } catch (error) {
      console.error('Caption download error:', error)
      window.alert(`Não foi possível baixar a legenda (${error})`)
    }
  }

  // item sem ação aparece desativado (aviso)
  private showMenu(x: number, y: number, label: string, items: MenuItem[]) {
    document.getElementById(MENU_ID)?.remove()

    const menu = document.createElement('div')
    menu.id = MENU_ID
    menu.setAttribute(UI_MARK, '')
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-label', label)
    menu.style.cssText = `
      position: fixed;
      background: rgba(0, 0, 0, 0.9);
      border: 1px solid rgba(255, 255, 255, 0.2);
      border-radius: 6px;
      padding: 8px 0;
      z-index: 2147483647;
      font-family: Arial, sans-serif;
      font-size: 14px;
      color: white;
      min-width: 150px;
      display: flex;
      flex-direction: column;
    `

    const close = () => {
      menu.remove()
      document.removeEventListener('click', close)
    }

    items.forEach(({ label, action }) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.setAttribute('role', 'menuitem')
      item.textContent = label
      item.disabled = !action
      item.style.cssText = `
        padding: 8px 16px;
        background: transparent;
        border: 0;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: ${action ? 'pointer' : 'default'};
        opacity: ${action ? 1 : 0.6};
      `
      item.addEventListener('mouseenter', () => {
        item.style.backgroundColor = 'rgba(255, 255, 255, 0.1)'
      })
      item.addEventListener('mouseleave', () => {
        item.style.backgroundColor = 'transparent'
      })
      item.addEventListener('click', () => {
        action?.()
        close()
      })
      menu.appendChild(item)
    })
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close()
    })
    ;(document.fullscreenElement || document.body).appendChild(menu)

    // perto das bordas o menu abre para dentro da janela
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - menu.offsetWidth))}px`
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - menu.offsetHeight))}px`
    ;(menu.firstElementChild as HTMLElement).focus()

    // clique fora fecha o menu
    setTimeout(() => document.addEventListener('click', close), 100)
  }

  private async handlePositionChange(position: string) {
    // posição predefinida substitui coordenadas salvas pelo arraste
    await chrome.storage.local.remove(['subtitleCenterX', 'subtitleY'])
    await this.saveSubtitlePosition(
      null,
      null,
      position === 'reset' ? 'bottom' : position,
    )

    // a caixa é recriada na próxima legenda, já na nova posição
    if (this.floatingSubtitle) {
      this.floatingSubtitle.remove()
      this.floatingSubtitle = null
    }
  }

  private async saveSubtitlePosition(
    x?: number | null,
    y?: number | null,
    position?: string,
  ) {
    try {
      const updateData: Partial<StorageData> = {}

      if (x !== null && x !== undefined) updateData.subtitleCenterX = x
      if (y !== null && y !== undefined) updateData.subtitleY = y
      if (position) updateData.subtitlePosition = position as any

      await chrome.storage.local.set(updateData)
    } catch (error) {
      console.error('Error saving subtitle position:', error)
    }
  }

  private cleanupSubtitles() {
    if (this.floatingSubtitle) {
      this.floatingSubtitle.remove()
      this.floatingSubtitle = null
    }

    const allFloatingSubtitles = document.querySelectorAll(
      '.udemy-translate-floating-subtitle',
    )
    allFloatingSubtitles.forEach((subtitle) => {
      subtitle.remove()
    })

    if (this.subtitleTimeout !== null) {
      clearTimeout(this.subtitleTimeout)
      this.subtitleTimeout = null
    }
  }

  public handleStorageChange(changes: {
    [key: string]: chrome.storage.StorageChange
  }) {
    console.log('Storage changed:', Object.keys(changes))
    if (changes.status) {
      this.enabled = !!changes.status.newValue
      this.ensureToggleButton()
    }
    if (changes.status || changes.domConfigs) {
      this.getStorageData()
        .then(({ status, domConfigs }) => {
          this.domainAllowed = !!this.isDomainAllowed(domConfigs)
          this.ensureToggleButton()
          if (status && this.isDomainAllowed(domConfigs)) {
            console.log('Status or domConfigs changed, starting translation')
            this.startTranslation()
          } else {
            console.log('Status or domConfigs changed, stopping translation')
            this.stopTranslation()
          }
        })
        .catch((error) => {
          console.error('Error in storage change:', error)
        })
    }
    if (
      changes.prompt ||
      changes.providerConfig ||
      changes.promptContext ||
      changes.sourceLang ||
      changes.targetLang
    ) {
      // o cache só vale para o prompt/modelo/idiomas que geraram a tradução; a legenda que está na
      // tela é reavaliada com a configuração nova (sem isso ela ficaria oculta e sem tradução)
      this.translationCache = new Map()
      this.lastSubtitleContent = ''
    }
  }

  public handleVisibilityChange() {
    // extensão recarregada: script órfão não tem mais acesso ao storage
    if (!chrome.runtime?.id) return this.stopTranslation()
    this.isActive = !document.hidden
    console.log('Visibility changed, isActive:', this.isActive)
    if (this.isActive) {
      this.getStorageData()
        .then(({ status, domConfigs }) => {
          if (status && this.isDomainAllowed(domConfigs)) {
            console.log('Page became visible, starting translation')
            this.startTranslation()
          } else {
            console.log(
              'Page became visible, but translation not enabled or domain not allowed',
            )
          }
        })
        .catch((error) => {
          console.error('Error in visibility change:', error)
        })
    } else {
      console.log('Page became hidden, stopping translation')
      this.stopTranslation()
    }
  }
}

const translationManager = new TranslationManager()

// Start the translation manager when the content script loads
translationManager.start()
