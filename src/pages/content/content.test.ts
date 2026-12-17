// Drives the real content script in jsdom with a fake chrome API.
// Real timers on purpose: the script's own setInterval + lodash debounce + async
// chrome callbacks are the behaviour under test; jest 27 fake timers cannot
// interleave the promise microtasks between them.
const SELECTOR = '[data-purpose="captions-cue-text"]'
const caption = (t: string) =>
  `<div class="captions-display-module--captions-container--AezHx"><div class="captions-display-module--captions-cue-text--KMBV6" data-purpose="captions-cue-text">${t}</div></div>`

type Reply = { delay: number; response: unknown; lastError?: string }
type Detection = { isReliable: boolean; languages: { language: string }[] }
const english: Detection = { isReliable: true, languages: [{ language: 'en' }] }
type StorageListener = (changes: object, area: string) => void

const setup = (
  reply: (text: string) => Reply,
  {
    html = caption('Hello'),
    settings: extra = {},
    // what Chrome's local language detector says about each caption
    detect = (_text: string): Detection => english,
  } = {},
) => {
  const settings: Record<string, unknown> = {
    status: true,
    domConfigs: [{ domain: window.location.origin, selector: SELECTOR }],
    ...extra,
  }
  const changeListeners: StorageListener[] = []
  const sent: string[] = []
  const sources: string[] = []
  let alive = true
  const runtime = {
    id: 'test' as string | undefined,
    lastError: undefined as { message: string } | undefined,
    onMessage: { addListener: () => {} },
    sendMessage: (
      msg: { text: string; source: string },
      cb: (r: unknown) => void,
    ) => {
      sent.push(msg.text)
      sources.push(msg.source)
      const { delay, response, lastError } = reply(msg.text)
      // responses arriving after stop() belong to a finished test
      setTimeout(() => {
        if (!alive) return
        runtime.lastError = lastError ? { message: lastError } : undefined
        cb(response)
        runtime.lastError = undefined
      }, delay)
    },
  }
  Object.assign(globalThis, {
    chrome: {
      runtime,
      i18n: { detectLanguage: async (text: string) => detect(text) },
      storage: {
        local: {
          get: (_: unknown, cb: (r: object) => void) => cb({ ...settings }),
          set: async (v: Record<string, unknown>) => change(v),
        },
        onChanged: {
          addListener: (l: StorageListener) => changeListeners.push(l),
        },
      },
    },
  })
  document.head.innerHTML = ''
  document.body.innerHTML = html
  const shown: string[] = []
  const observer = new MutationObserver(() => {
    const t = document.querySelector('.translated-subtitle')?.textContent
    if (t && shown[shown.length - 1] !== t) shown.push(t)
  })
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  jest.isolateModules(() => require('./index'))
  const setCaption = (t: string) => {
    document.querySelector('[data-purpose="captions-cue-text"]')!.textContent =
      t
  }
  const change = (changes: Record<string, unknown>) => {
    Object.assign(settings, changes)
    const event = Object.fromEntries(
      Object.entries(changes).map(([k, v]) => [k, { newValue: v }]),
    )
    changeListeners.forEach((l) => l(event, 'local'))
  }
  // what Chrome does to an orphaned content script after the extension reloads
  const invalidate = () => {
    runtime.id = undefined
  }
  const stop = () => {
    alive = false
    observer.disconnect()
    runtime.id = 'test'
    change({ status: false })
  }
  return {
    sent,
    sources,
    shown,
    settings,
    setCaption,
    change,
    invalidate,
    stop,
  }
}

const ok = (text: string, delay = 50, translated = `PT:${text}`): Reply => ({
  delay,
  response: { type: 'TRANSLATED_TEXT', translatedText: translated },
})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('does not resend a caption whose translation is still in flight', async () => {
  const s = setup((t) => ok(t, 2500))
  await sleep(3000)
  s.stop()
  expect(s.sent.filter((t) => t === 'Hello')).toHaveLength(1)
}, 10000)

test('a late translation of an old caption never replaces the current one', async () => {
  const s = setup((t) => ok(t, t === 'Hello' ? 1500 : 50))
  await sleep(700)
  s.setCaption('World')
  await sleep(1500)
  s.stop()
  expect(s.shown).toContain('PT:World')
  expect(s.shown.slice(s.shown.indexOf('PT:World'))).not.toContain('PT:Hello')
}, 10000)

test('a translation finishing after the user turns it off does not reappear', async () => {
  const s = setup((t) => ok(t, 800))
  await sleep(500)
  s.change({ status: false })
  await sleep(900)
  const box = document.querySelector('#udemy-translate-floating-subtitle')
  s.stop()
  expect(box).toBeNull()
}, 10000)

test('once turned off, new captions trigger no API calls', async () => {
  const s = setup((t) => ok(t))
  await sleep(500)
  s.change({ status: false })
  s.setCaption('World')
  await sleep(800)
  s.setCaption('Again')
  await sleep(800)
  s.stop()
  expect(s.sent).toEqual(['Hello'])
}, 10000)

test.each(['prompt', 'promptContext'])(
  'after a %s change, captions seen before are translated again',
  async (key) => {
    let n = 0
    const s = setup((t) => ok(t, 50, `PT${++n}:${t}`))
    await sleep(600)
    s.change({ [key]: 'Translate into Spanish' })
    s.setCaption('World')
    await sleep(500)
    s.setCaption('Hello')
    await sleep(500)
    s.stop()
    expect(s.shown).toContain('PT3:Hello')
  },
  10000,
)

test('a translation started before a prompt change is not cached', async () => {
  const s = setup((t) => ok(t, t === 'Hello' ? 800 : 50))
  await sleep(600) // Hello requested at ~400 ms, answers at ~1200 ms
  s.change({ prompt: 'Translate into Spanish' })
  await sleep(1000)
  s.setCaption('World')
  await sleep(500)
  s.setCaption('Hello')
  await sleep(500)
  s.stop()
  expect(s.sent.filter((t) => t === 'Hello')).toHaveLength(2)
}, 10000)

test('shows the API error instead of failing silently', async () => {
  const s = setup(() => ({
    delay: 50,
    response: { type: 'TRANSLATION_ERROR', error: 'No auth credentials found' },
  }))
  await sleep(800)
  s.stop()
  expect(s.shown.join(' ')).toContain('No auth credentials found')
}, 10000)

test('a failing caption is not re-requested every second while on screen', async () => {
  const s = setup(() => ({
    delay: 50,
    response: { type: 'TRANSLATION_ERROR', error: 'Rate limited' },
  }))
  await sleep(2600)
  s.stop()
  expect(s.sent).toHaveLength(1)
}, 10000)

test('after the extension is reloaded the orphaned script restores the original caption', async () => {
  const s = setup((t) => ok(t))
  await sleep(600)
  s.invalidate()
  await sleep(600)
  const hidden = document.getElementById('hide-original-subtitle-style')
  const box = document.querySelector('#udemy-translate-floating-subtitle')
  s.stop()
  expect(hidden).toBeNull()
  expect(box).toBeNull()
}, 10000)

test('orphaned script ignores tab switches instead of logging an error', async () => {
  const s = setup((t) => ok(t))
  await sleep(300)
  s.invalidate()
  const error = jest.spyOn(console, 'error').mockImplementation(() => {})
  document.dispatchEvent(new Event('visibilitychange'))
  await sleep(50)
  const logged = error.mock.calls.length
  error.mockRestore()
  s.stop()
  expect(logged).toBe(0)
}, 10000)

test('keeps @ characters that are part of the translation', async () => {
  const s = setup((t) => ok(t, 50, 'escreva para ana@exemplo.com'))
  await sleep(600)
  s.stop()
  expect(s.shown).toContain('escreva para ana@exemplo.com')
}, 10000)

test('when captions repeat (A, B, A) the last one is translated', async () => {
  const s = setup((t) => ok(t), {
    html: caption('A') + caption('B') + caption('A'),
  })
  await sleep(600)
  s.stop()
  expect(s.sent[0]).toBe('A')
}, 10000)

test('the translation copies font size, background and max width of the Udemy caption', async () => {
  const s = setup((t) => ok(t), {
    html: `<div data-purpose="captions-cue-text" style="font-size: 30px; background-color: rgb(1, 2, 3); max-width: 700px">Hello</div>`,
  })
  await sleep(600)
  const translated = document.querySelector<HTMLElement>('.translated-subtitle')
  s.stop()
  expect(translated?.style.fontSize).toBe('30px')
  expect(translated?.style.backgroundColor).toBe('rgb(1, 2, 3)')
  expect(translated?.style.maxWidth).toBe('700px')
}, 10000)

test('shows only the translation unless the original is enabled', async () => {
  const s = setup((t) => ok(t))
  await sleep(600)
  const original = document.querySelector('.original-subtitle')
  const translated = document.querySelector('.translated-subtitle')
  s.stop()
  expect(original).toBeNull()
  expect(translated?.textContent).toBe('PT:Hello')
}, 10000)

test('a broad selector never re-translates the extension’s own caption', async () => {
  const s = setup((t) => ok(t), {
    html: '<div>Hello</div>',
    settings: {
      domConfigs: [{ domain: window.location.origin, selector: 'div' }],
    },
  })
  await sleep(1500)
  s.stop()
  expect(s.sent).toEqual(['Hello'])
}, 10000)

test('a position saved on a bigger screen is pulled back into the window', async () => {
  const s = setup((t) => ok(t), {
    settings: { subtitleCenterX: 5000, subtitleY: 5000 },
  })
  await sleep(600)
  const box = document.querySelector<HTMLElement>(
    '#udemy-translate-floating-subtitle',
  )
  s.stop()
  expect(box?.style.left).toBe(`${window.innerWidth}px`)
  expect(box?.style.top).toBe(`${window.innerHeight}px`)
}, 10000)

test('a caption that returns while its translation is pending is not sent twice', async () => {
  const s = setup((t) => ok(t, 1500))
  await sleep(600)
  s.setCaption('World')
  await sleep(400)
  s.setCaption('Hello')
  await sleep(400)
  s.stop()
  expect(s.sent).toEqual(['Hello', 'World'])
}, 10000)

test('a connection retry is dropped once the caption leaves the screen', async () => {
  let first = true
  const s = setup((t) => {
    if (!first) return ok(t)
    first = false
    return {
      delay: 0,
      response: undefined,
      lastError:
        'Could not establish connection. Receiving end does not exist.',
    }
  })
  await sleep(600)
  document.querySelector(SELECTOR)!.remove()
  await sleep(2500)
  s.stop()
  expect(s.sent).toEqual(['Hello'])
}, 10000)

test('an invalid selector removes the hiding style and sends nothing', async () => {
  const s = setup((t) => ok(t))
  await sleep(600)
  const before = document.getElementById('hide-original-subtitle-style')
  s.change({ domConfigs: [{ domain: window.location.origin, selector: '[' }] })
  await sleep(100)
  const after = document.getElementById('hide-original-subtitle-style')
  s.setCaption('World')
  await sleep(600)
  s.stop()
  expect(before).not.toBeNull()
  expect(after).toBeNull()
  expect(s.sent).toEqual(['Hello'])
}, 10000)

test('a tab loaded in the background sends nothing', async () => {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => true,
  })
  try {
    const s = setup((t) => ok(t))
    await sleep(800)
    s.stop()
    expect(s.sent).toEqual([])
  } finally {
    delete (document as { hidden?: boolean }).hidden
  }
}, 10000)

test('a selector matching an ancestor of the extension caption never feeds it back', async () => {
  const s = setup((t) => ok(t), {
    settings: {
      domConfigs: [{ domain: window.location.origin, selector: 'body' }],
    },
  })
  await sleep(1500)
  s.stop()
  expect(s.sent).toEqual(['Hello'])
}, 10000)

test('a broad selector does not hide the extension caption', async () => {
  const s = setup((t) => ok(t), {
    html: '<div>Hello</div>',
    settings: {
      domConfigs: [{ domain: window.location.origin, selector: 'div' }],
    },
  })
  await sleep(600)
  const box = document.getElementById('udemy-translate-floating-subtitle')!
  const line = box.querySelector<HTMLElement>('.translated-subtitle')!
  const page = document.body.firstElementChild as HTMLElement
  s.stop()
  expect(getComputedStyle(page).display).toBe('none')
  expect(getComputedStyle(box).display).not.toBe('none')
  expect(getComputedStyle(line).display).not.toBe('none')
}, 10000)

test('only a real left-button drag saves the caption position', async () => {
  const s = setup((t) => ok(t))
  await sleep(600)
  const box = document.getElementById('udemy-translate-floating-subtitle')!
  const press = (button: number, x = 10) =>
    box.dispatchEvent(
      new MouseEvent('mousedown', {
        button,
        clientX: x,
        clientY: x,
        bubbles: true,
      }),
    )
  press(0)
  document.dispatchEvent(new MouseEvent('mouseup'))
  press(2)
  document.dispatchEvent(new MouseEvent('mouseup'))
  const afterClicks = s.settings.subtitleCenterX
  press(0)
  document.dispatchEvent(
    new MouseEvent('mousemove', { clientX: 40, clientY: 40 }),
  )
  document.dispatchEvent(new MouseEvent('mouseup'))
  await sleep(50)
  s.stop()
  expect(afterClicks).toBeUndefined()
  expect(s.settings.subtitleCenterX).toBeDefined()
}, 10000)

test('the position menu opens inside the window, uses buttons and closes with Esc', async () => {
  const s = setup((t) => ok(t))
  await sleep(600)
  const box = document.getElementById('udemy-translate-floating-subtitle')!
  box.dispatchEvent(
    new MouseEvent('contextmenu', {
      clientX: 5000,
      clientY: 5000,
      bubbles: true,
    }),
  )
  const menu = document.getElementById('subtitle-position-menu')!
  const items = menu.querySelectorAll('button[role="menuitem"]')
  const { left, top } = menu.style
  const focused = document.activeElement === items[0]
  menu.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  )
  s.stop()
  expect(items).toHaveLength(4)
  expect(focused).toBe(true)
  expect(parseFloat(left)).toBeLessThanOrEqual(window.innerWidth)
  expect(parseFloat(top)).toBeLessThanOrEqual(window.innerHeight)
  expect(document.getElementById('subtitle-position-menu')).toBeNull()
}, 10000)

test('a caption already in the target language is left to Udemy and costs nothing', async () => {
  const s = setup((t) => ok(t), {
    html: caption('Olá a todos'),
    detect: () => ({ isReliable: true, languages: [{ language: 'pt' }] }),
  })
  await sleep(800)
  const hidden = document.getElementById('hide-original-subtitle-style')
  const box = document.getElementById('udemy-translate-floating-subtitle')
  s.stop()
  expect(s.sent).toEqual([])
  expect(hidden).toBeNull()
  expect(box).toBeNull()
}, 10000)

test('the detected language goes with the request; unsure detection keeps the last sure one', async () => {
  const s = setup((t) => ok(t), {
    detect: (text) =>
      text === 'Hola amigos'
        ? { isReliable: true, languages: [{ language: 'es' }] }
        : { isReliable: false, languages: [{ language: 'und' }] },
  })
  await sleep(600) // "Hello" unsure, nothing sure yet: fallback English
  s.setCaption('Hola amigos')
  await sleep(500)
  s.setCaption('Ok')
  await sleep(500)
  s.stop()
  expect(s.sources).toEqual(['en', 'es', 'es'])
}, 10000)

test('a fixed source language skips detection', async () => {
  const detect = jest.fn(() => english)
  const s = setup((t) => ok(t), { settings: { sourceLang: 'fr' }, detect })
  await sleep(600)
  s.stop()
  expect(s.sources).toEqual(['fr'])
  expect(detect).not.toHaveBeenCalled()
}, 10000)

test('changing the target while a caption stays on screen translates it instead of hiding it', async () => {
  const s = setup((t) => ok(t), { settings: { targetLang: 'en' } })
  await sleep(600)
  const before = document.getElementById('hide-original-subtitle-style')
  s.change({ targetLang: 'pt' })
  await sleep(800)
  const hidden = document.getElementById('hide-original-subtitle-style')
  const line = document.querySelector('.translated-subtitle')?.textContent
  s.stop()
  expect(before).toBeNull()
  expect(s.sent).toEqual(['Hello'])
  expect(hidden).not.toBeNull()
  expect(line).toBe('PT:Hello')
}, 10000)

test('a pending translation does not come back after the caption went back to Udemy', async () => {
  const s = setup((t) => ok(t, 1500))
  await sleep(600) // request in flight
  s.change({ targetLang: 'en' })
  await sleep(1800)
  const box = document.getElementById('udemy-translate-floating-subtitle')
  const hidden = document.getElementById('hide-original-subtitle-style')
  s.stop()
  expect(box).toBeNull()
  expect(hidden).toBeNull()
}, 10000)

test('the same text detected from another language is translated again', async () => {
  const sure = (language: string) => ({
    isReliable: true,
    languages: [{ language }],
  })
  const s = setup((t) => ok(t), {
    html: caption('Hi there friends'),
    detect: (text) =>
      text === 'Hi there friends'
        ? sure('en')
        : text === 'Guten Tag zusammen'
        ? sure('de')
        : { isReliable: false, languages: [{ language: 'de' }] },
  })
  for (const text of ['Gift', 'Guten Tag zusammen', 'Gift']) {
    await sleep(500)
    s.setCaption(text)
  }
  await sleep(500)
  s.stop()
  expect(s.sent).toEqual([
    'Hi there friends',
    'Gift',
    'Guten Tag zusammen',
    'Gift',
  ])
  expect(s.sources).toEqual(['en', 'en', 'de', 'de'])
}, 10000)

test('native <video> captions (Coursera default) are read from the active cues, video stays visible', async () => {
  const cues = [{ text: 'Hello <i>there</i>' }]
  const s = setup((t) => ok(t), {
    html: '<video></video>',
    settings: {
      domConfigs: [{ domain: window.location.origin, selector: 'video' }],
    },
  })
  const video = document.querySelector('video')!
  Object.defineProperty(video, 'textTracks', {
    value: [
      { kind: 'metadata', mode: 'hidden', activeCues: [{ text: 'chapter' }] },
      { kind: 'subtitles', mode: 'showing', activeCues: cues },
    ],
  })
  await sleep(600)
  cues[0] = { text: 'World' }
  await sleep(600)
  const display = getComputedStyle(video).display
  s.stop()
  expect(s.sent).toEqual(['Hello there', 'World'])
  expect(s.shown).toContain('PT:World')
  expect(display).not.toBe('none')
}, 10000)
