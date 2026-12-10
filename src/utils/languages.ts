// code: idioma base (o que chrome.i18n.detectLanguage devolve, sem região)
// name: como vai no prompt; label: como aparece nas opções
export const LANGUAGES = [
  { code: 'en', name: 'English', label: 'Inglês' },
  { code: 'pt', name: 'Brazilian Portuguese', label: 'Português (Brasil)' },
  { code: 'es', name: 'Spanish', label: 'Espanhol' },
  { code: 'fr', name: 'French', label: 'Francês' },
  { code: 'de', name: 'German', label: 'Alemão' },
  { code: 'it', name: 'Italian', label: 'Italiano' },
  { code: 'ja', name: 'Japanese', label: 'Japonês' },
  { code: 'ko', name: 'Korean', label: 'Coreano' },
  { code: 'zh', name: 'Chinese', label: 'Chinês' },
]

export const AUTO_SOURCE = 'auto'
// reserva quando a detecção automática não tem certeza
export const FALLBACK_SOURCE = 'en'
export const DEFAULT_TARGET = 'pt'

// 'pt-BR', 'pt_BR' e 'pt' são o mesmo idioma
export const baseLanguage = (code: string) =>
  code.toLowerCase().split(/[-_]/)[0]

export const sameLanguage = (a: string, b: string) =>
  baseLanguage(a) === baseLanguage(b)

// idioma fora da lista vai pelo próprio código (o modelo entende "sk", "hu"...)
const languageName = (code: string) =>
  LANGUAGES.find((l) => l.code === baseLanguage(code))?.name ?? code

export const fillPrompt = (prompt: string, source: string, target: string) =>
  prompt
    .replace(/\{source\}/g, languageName(source))
    .replace(/\{target\}/g, languageName(target))
