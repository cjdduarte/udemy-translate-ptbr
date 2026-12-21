# Udemy Translate PT-BR — AGENTS.md

Na UnidadeD, siga antes a governança em `../../../_governanca/AGENTS.md` e o
workflow em `../../../_governanca/_workflows/CANONICAL-WORKFLOW.md`. Este
arquivo só acrescenta o que é próprio do projeto. Fora da UnidadeD (clone do
GitHub), esses caminhos não existem: valem só as regras abaixo.

## 1) Escopo e precedência

- Extensão do Chrome (Manifest V3) que traduz as legendas das aulas da Udemy e
  da Coursera com um modelo de IA (OpenRouter ou API compatível com OpenAI).
  Fork de `ChenYCL/chrome-extension-udemy-translate` (MIT).
- Sem servidor, banco, OpenSpec ou deploy. Distribuição: zip em
  `release/`, publicado em GitHub Releases.
- O repositório Git é esta pasta (`repo/`). A pasta pai, `Apps/UdemySRT/`,
  fica fora do Git e guarda `historico-antes-do-initial.bundle` (histórico
  anterior ao commit inicial; não apagar) e `EXPORTAR_LEGENDAS_CURSO.md`
  (procedimento local para exportar as legendas de um curso inteiro). Esse
  procedimento importa `src/pages/content/captions.ts`: renomear ou mudar a
  assinatura de `vttToSrt`/`vttToTxt` exige atualizá-lo.
- Precedência: governança global → este arquivo → `README.md`.

## 2) Ambiente e comandos

Node.js 24 e npm. Versões e fontes: `docs/VERSIONS.md`.

| Comando | Faz |
|---|---|
| `scripts/dev.sh setup` | `npm ci` |
| `scripts/dev.sh up` | build de desenvolvimento com recompilação |
| `scripts/dev.sh check` | testes (Jest) + tipos (`tsc`) |
| `scripts/dev.sh build` | `build/` + `release/Udemy_Translate_PT-BR-v<versão>.zip` |
| `scripts/dev.sh update` | relatório de dependências (`check-updates.sh report`) |
| `scripts/check-updates.sh interactive` | aplica updates com seleção e confirmação |

Os scripts `scripts/*.js` (`start`, `build`, `test`, `zip`) vêm do Create React
App ejetado e são chamados pelo `package.json`; não duplicá-los.

## 3) Validação oficial

- Toda mudança de código: `scripts/dev.sh check` verde.
- Mudança que vai para o usuário: `scripts/dev.sh build` deve imprimir
  "Compiled successfully".
- Mudança no script de página (`src/pages/content/`) ou em seletor de site:
  o jsdom não reproduz o player real (nem `::cue`). Teste manual na aula do
  site, com a extensão recarregada em `chrome://extensions` e a aba recarregada.

## 4) Segredos e dados sensíveis

- A chave de API fica só em `chrome.storage.local` do navegador do usuário;
  nunca em código, teste, fixture ou log. Os testes usam provedores falsos.
- Não há `.env`. HAR, prints e DOM de aulas trazem cookies e dados da conta do
  usuário: usar só localmente, nunca commitar.
- A legenda da aula é enviada ao provedor configurado; ampliar o que é lido ou
  enviado é mudança de privacidade.

## 5) Ações de alto impacto

- Commit, push, tag e release no GitHub só com pedido explícito.
- Ampliar `host_permissions`, `content_scripts.matches` ou `permissions` do
  `public/manifest.json` é `R3` (privacidade e superfície de ataque).
- Tradução real chama API paga: só o usuário testa com a própria chave.

## Contratos do domínio

- Cada site é `{ domain, selector }` em `domConfigs` (storage). Padrões em
  `DEFAULT_SETTINGS` (`src/pages/background/index.ts`). Instalação existente
  guarda o seletor antigo: troca de seletor padrão exige migração em
  `RENAMED_SELECTORS`, e site novo só entra para quem atualiza com regra de
  versão anterior (ver o caso Coursera no `onInstalled`).
- `<video>` no seletor: o texto vem das faixas de legenda ativas
  (`textTracks`), e só o `::cue` é escondido, nunca o vídeo.
- Tudo o que a extensão insere na página leva o atributo
  `data-udemy-translate` e nunca é lido como legenda nem escondido.

## Fontes por gatilho

| Papel | Fonte | Consultar quando |
|---|---|---|
| Uso e comportamento | `README.md` | mudar comportamento visível ao usuário |
| Versões | `docs/VERSIONS.md` | dependência, runtime ou update |
| Evidência | `src/**/*.test.ts(x)` e `scripts/dev.sh check` | concluir mudança |
| Distribuição | `release/` e GitHub Releases | publicar versão |

## Política de commits

Conventional Commits em inglês. A versão fica em `package.json` (o build a
copia para o manifest); `public/manifest.json` acompanha.
