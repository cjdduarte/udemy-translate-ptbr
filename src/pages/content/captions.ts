// legenda completa da aula da Udemy (a página só mostra uma frase por vez)
export type UdemyCaption = {
  locale_id: string
  video_label: string
  title: string
  url: string
}

// a página da aula traz o curso em data-module-args e a aula no endereço
export const udemyCaptions = async (): Promise<UdemyCaption[]> => {
  const args = document.querySelector<HTMLElement>(
    '[data-module-args*="courseId"]',
  )?.dataset.moduleArgs
  const courseId = args && JSON.parse(args).courseId
  const lectureId = window.location.pathname.match(/\/lecture\/(\d+)/)?.[1]
  if (!courseId || !lectureId) return []
  const response = await fetch(
    `${window.location.origin}/api-2.0/users/me/subscribed-courses/${courseId}/lectures/${lectureId}/?fields[asset]=captions`,
  )
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const { asset } = await response.json()
  return asset?.captions ?? []
}

const TIME =
  /^((?:\d+:)?\d{2}:\d{2}[.,]\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}[.,]\d{3})/
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
}

// blocos do WebVTT com tempo; cabeçalho, NOTE/STYLE e configurações de posição ficam de fora
const cues = (vtt: string) =>
  vtt
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .flatMap((block) => {
      const lines = block.split('\n')
      const at = lines.findIndex((line) => TIME.test(line))
      if (at < 0) return []
      const [, start, end] = lines[at].match(TIME)!
      const text = lines
        .slice(at + 1)
        .join('\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&(amp|lt|gt|nbsp);/g, (_, e) => ENTITIES[e])
        .trim()
      return text ? [{ start, end, text }] : []
    })

// SRT exige hora com 2 dígitos e vírgula antes dos milissegundos
const srtTime = (time: string) => {
  const parts = time.replace('.', ',').split(':')
  if (parts.length === 2) parts.unshift('00')
  parts[0] = parts[0].padStart(2, '0')
  return parts.join(':')
}

export const vttToSrt = (vtt: string) =>
  cues(vtt)
    .map(
      (cue, i) =>
        `${i + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`,
    )
    .join('\n')

export const vttToTxt = (vtt: string) =>
  cues(vtt)
    .map((cue) => cue.text)
    .join('\n')
