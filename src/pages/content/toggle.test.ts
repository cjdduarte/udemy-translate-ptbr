// Own file: the content script keeps a 1 s interval alive, so instances from
// other tests would otherwise touch this DOM.
const settings: Record<string, unknown> = {
  status: true,
  domConfigs: [{ domain: window.location.origin, selector: '.cue' }],
}
const listeners: ((c: object, area: string) => void)[] = []
const set = async (v: Record<string, unknown>) => {
  Object.assign(settings, v)
  const changes = Object.fromEntries(
    Object.entries(v).map(([k, n]) => [k, { newValue: n }]),
  )
  listeners.forEach((l) => l(changes, 'local'))
}
const tick = () => new Promise((r) => setTimeout(r, 50))

test('PT button sits before captions, mirrors the switch and ignores script clicks', async () => {
  Object.assign(globalThis, {
    chrome: {
      runtime: { id: 'test', onMessage: { addListener: () => {} } },
      storage: {
        onChanged: {
          addListener: (l: (typeof listeners)[0]) => listeners.push(l),
        },
        local: {
          get: (_: unknown, cb: (r: object) => void) => cb({ ...settings }),
          set,
        },
      },
    },
  })
  document.body.innerHTML = `<div class="bar">
    <div class="slot"><button class="ud-btn" data-purpose="captions-dropdown-button"></button></div>
    <div class="slot"><button data-purpose="fullscreen-toggle-button"></button></div>
  </div>`
  jest.isolateModules(() => require('./index'))
  await tick()

  const button = document.getElementById('udemy-translate-toggle')!
  expect(button.parentElement?.className).toBe('bar')
  expect(
    button.nextElementSibling?.firstElementChild?.getAttribute('data-purpose'),
  ).toBe('captions-dropdown-button')
  expect(button.className).toBe('ud-btn')
  expect(button.getAttribute('aria-pressed')).toBe('true')

  // a page script cannot switch translation (and its cost) on or off
  button.click()
  expect(settings.status).toBe(true)

  await set({ status: false })
  expect(button.getAttribute('aria-pressed')).toBe('false')

  // origin removed from "Sites": no button
  await set({ domConfigs: [] })
  await tick()
  expect(document.getElementById('udemy-translate-toggle')).toBeNull()
})

export {}
