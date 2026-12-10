// {source} e {target} viram os idiomas de origem e destino na hora do envio
export const DEFAULT_PROMPT =
  'Translate the following {source} video subtitle into {target}. Reply with the translation only, without notes or quotes.'

// padrão fixo antigo (inglês → pt-BR), migrado para DEFAULT_PROMPT ao atualizar
export const OLD_DEFAULT_PROMPT =
  'Translate the following English video subtitle into Brazilian Portuguese. Reply with the translation only, without notes or quotes.'

// usado enquanto o usuário não editar o campo; campo apagado ('') = sem contexto
export const DEFAULT_PROMPT_CONTEXT =
  'This is a subtitle from a course; keep technical terms in English.'
