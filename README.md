<p align="center">
  <img src="public/icon-128.png" alt="" width="96" height="96">
</p>

<h1 align="center">Udemy Translate PT-BR</h1>

<p align="center">
  Legendas das aulas da Udemy e da Coursera traduzidas para português do Brasil em tempo real, com IA.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-blue" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/IA-OpenRouter-6566F1" alt="OpenRouter">
</p>

Extensão do Chrome que lê a legenda do player da Udemy ou da Coursera e mostra a
tradução no lugar, com o mesmo estilo, usando um modelo de IA via
[OpenRouter](https://openrouter.ai) ou qualquer API compatível com OpenAI.

> Fork de [ChenYCL/chrome-extension-udemy-translate](https://github.com/ChenYCL/chrome-extension-udemy-translate),
> adaptado para a Udemy e o português do Brasil. Créditos e licença no
> [fim desta página](#créditos-e-licença).

## Como funciona

1. O script da extensão roda só em páginas `https://*.udemy.com/*` e
   `https://*.coursera.org/*`.
2. Ele lê a legenda que o player mostra (CC ligado) e esconde a original. Na
   Udemy, pelo atributo `data-purpose="captions-cue-text"`; na Coursera, pelas
   faixas de legenda do `<video>` (o player as desenha de forma nativa) ou, se o
   estilo próprio de legenda estiver ligado no player, pelos `<span>` dentro de
   `data-testid="customCaptions"`.
3. O texto vai para o service worker, que chama `POST {URL base}/chat/completions`
   com o prompt configurado (ver [O que é enviado ao modelo](#o-que-é-enviado-ao-modelo)).
4. Uma legenda flutuante mostra a tradução com a mesma fonte, tamanho, largura e
   fundo da legenda do player, em amarelo; o original em inglês só aparece se ligado
   no popup. Traduções ficam em cache durante a aula; a legenda some 3 s após a
   última frase.
5. Sem legenda na tela (CC desligado, aula sem legenda, pausa entre falas) nada é
   enviado: a extensão só confere a página localmente a cada 0,3 s.
6. **Idioma de origem automático:** o detector de idioma do próprio Chrome
   (local, sem custo) identifica o idioma de cada legenda; frase curta demais para
   ter certeza usa o último idioma detectado na aba ou, se não houver, inglês.
   Legenda que já está no idioma de destino (ex.: "Português [Automático]") não é
   traduzida: fica a legenda do player e nenhuma chamada é feita.

## Instalação

**Pacote pronto:** baixe o `.zip` em
[Releases](https://github.com/cjdduarte/udemy-translate-ptbr/releases), descompacte e
carregue a pasta (passo abaixo).

**A partir do código** (Node.js 24 testado):

```bash
git clone https://github.com/cjdduarte/udemy-translate-ptbr.git
cd udemy-translate-ptbr
npm install
npm run build        # gera build/ e release/Udemy_Translate_PT-BR-v<versão>.zip
```

No Chrome: `chrome://extensions` → **Modo do desenvolvedor** → **Carregar sem
compactação** → escolha a pasta `build/` (ou a pasta descompactada do zip).

**Atualizar depois de mudar o código:** `npm run build`, clique em ↻ na
extensão e recarregue (F5) as abas da Udemy. Erros antigos continuam na lista
**Erros** até você clicar em **Remover tudo**.

## Configuração

Ícone da extensão → engrenagem (**Configurações**), ou botão direito → Opções.

| Card | O que configurar |
|------|------------------|
| Provedor | **Compatível com OpenAI** (padrão) ou **Ollama (local)**. Atalhos: OpenRouter, OpenAI. |
| | Padrão: URL base `https://openrouter.ai/api/v1`, modelo `anthropic/claude-haiku-5.5`. |
| | **Chave de API**: fica salva só neste navegador (`chrome.storage.local`). |
| | **Testar conexão** traduz "Hello, how are you?" e mostra o resultado ou o erro. |
| Tradução | **Idioma de origem** (padrão: Automático; reserva: inglês) e **Idioma de destino** (padrão: Português (Brasil)). Prompt enviado com cada legenda, com `{source}`/`{target}` trocados pelos idiomas. |
| Sites | Origem + seletor CSS da legenda. Padrão: `https://www.udemy.com` com `[data-purpose="captions-cue-text"]` e `https://www.coursera.org` com `video, [data-testid="customCaptions"] > div > span`. |

Udemy Business (`https://<empresa>.udemy.com`): adicione essa origem em **Sites**
com o mesmo seletor.

Quem atualiza da 1.0.x ganha a linha da Coursera em **Sites** automaticamente;
se apagá-la, ela não volta em atualizações futuras.

## Uso

1. Ícone da extensão → interruptor **Lig**, ou o botão **PT** na barra do player
   (Udemy: ao lado do CC; Coursera: ao lado da engrenagem; apagado = desligado).
2. Abra uma aula (`https://www.udemy.com/course/.../learn/lecture/...` ou
   `https://www.coursera.org/learn/.../lecture/...`).
3. No player, ligue a legenda em inglês (Udemy: **CC**; Coursera: engrenagem →
   legendas). Dê play.
4. A legenda traduzida aparece perto do rodapé. Arraste (botão esquerdo) para
   mover; botão direito para **Topo / Centro / Rodapé / Redefinir posição**.
5. No popup: **Mostrar legenda original**, as cores do original e da tradução e
   o **Contexto da aula** (padrão: "This is a subtitle from a course; keep
   technical terms in English."; **Restaurar padrão** volta a ele; apague para não
   mandar contexto), que vai junto do prompt em cada legenda.
6. **Baixar a legenda original (só Udemy):** botão direito no **PT** → **Baixar
   SRT** ou **Baixar TXT** de cada idioma da aula, inclusive a automática. É a
   legenda completa da aula atual, sem tradução e sem custo de API.
7. Passe o mouse no ícone da extensão: legendas traduzidas, tokens e custo
   (US$, quando a API informa, como na OpenRouter). Zera ao fechar o Chrome
   ou recarregar/atualizar a extensão.

## O que é enviado ao modelo

Uma chamada por frase nova, com duas mensagens:

```text
system: <Prompt das opções, com {source} e {target} já trocados>

        Context: <Contexto da aula do popup>
user:   <frase da legenda>
```

- **Prompt** (Opções → Tradução): padrão "Translate the following {source} video
  subtitle into {target}. Reply with the translation only, without notes or
  quotes." Ex.: legenda em inglês e destino português viram "English" e
  "Brazilian Portuguese". Quem tinha o prompt fixo antigo migra sozinho ao
  atualizar; prompt personalizado não muda.
- **Contexto da aula** (popup): padrão "This is a subtitle from a course; keep
  technical terms in English." Campo vazio = a linha `Context:` não é enviada.
- Na OpenRouter vai também `reasoning: { effort: "none" }` (sem raciocínio: mais
  rápido e barato).
- O modelo vê uma frase por vez, sem as anteriores; use o contexto para dar o
  assunto da aula.

## Problemas comuns

| Sintoma | Causa / solução |
|---------|-----------------|
| `chave de API recusada (User not found.)` | OpenRouter devolveu 401: chave inválida ou revogada. Gere outra em openrouter.ai/keys. |
| Nada aparece | Console da aula (F12) → filtre `Found elements`. `0` = seletor não bate com a página: inspecione a legenda e ajuste em **Sites**. Sem logs = interruptor desligado, origem diferente ou aba não recarregada. |
| Legenda do player aparece sem tradução | O idioma detectado é o de destino. Console (F12) → filtre `Idioma detectado`. Se estiver errado, fixe o **Idioma de origem** nas opções. |
| `⚠ ...` na legenda | Erro devolvido pela API; a mensagem diz qual. |
| `Extension context invalidated` | Script órfão de antes de recarregar a extensão. Recarregue a aba. |
| Chave sumiu das opções | A origem da URL base mudou (ver abaixo). Cole a chave de novo. |
| Legenda fora do lugar | Botão direito nela → **Redefinir posição**. |

## Privacidade e permissões

- O script de página roda **só** em `*.udemy.com` e `*.coursera.org`; não entra
  em outros sites.
- Chamadas de rede: a tradução, para a URL base configurada, e o `/health` do
  Ollama, só no teste com Ollama. A chave vai apenas no cabeçalho `Authorization`
  dessa requisição. Ao baixar a legenda, a página da Udemy consulta a própria API
  da Udemy e o CDN de legendas dela, com o login do navegador; nada vai ao
  provedor de IA.
- `host_permissions` em `https://*/*` (e `http://localhost/*`, para Ollama local)
  existe para permitir qualquer URL base de API, em qualquer porta; isso não
  injeta nada em páginas. HTTP fora de `localhost` é bloqueado.
- Mudar a origem da URL base (esquema, servidor ou porta) apaga a chave salva: a
  chave de um serviço nunca é enviada a outro. O campo da chave avisa quando isso
  acontece; cole a chave do serviço novo.
- O botão **PT** só responde a clique real do usuário; scripts da página não ligam
  a tradução.
- A legenda (texto da aula) é enviada ao provedor escolhido.

## Limitações conhecidas

- Tela cheia nativa do `<video>` não exibe a legenda traduzida; use a tela cheia do player.
- Na OpenRouter a extensão desliga o raciocínio do modelo (`reasoning.effort:
  "none"`), o que deixa a tradução mais rápida e barata. Modelos em que o
  raciocínio é obrigatório recusam isso: o erro do OpenRouter aparece na legenda.
  Use um modelo sem raciocínio obrigatório, como o padrão.
- Os menus de posição (botão direito na legenda) e de download (botão direito no
  **PT**) funcionam por teclado depois de abertos (Tab, Enter, Esc), mas abrir
  exige o mouse.
- O download da legenda é só na Udemy e só da original; a Coursera não tem o
  item.
- Toolchain de build antiga (Create React App ejetado, webpack 5): `npm audit`
  acusa vulnerabilidades nas dependências de desenvolvimento (não entram no zip).

## Desenvolvimento

```bash
scripts/dev.sh check    # testes (Jest) + tipos (tsc)
scripts/dev.sh build    # deve imprimir "Compiled successfully."; gera o zip em release/
scripts/dev.sh update   # dependências desatualizadas (só relatório)
scripts/dev.sh help     # todos os comandos
```

Regras para agentes de IA: `AGENTS.md`. Versões e fontes: `docs/VERSIONS.md`.

Estrutura:

- `src/pages/content/` — script da página (lê legenda, mostra a legenda
  traduzida, botão **PT**, menu de posição).
- `src/pages/background/` — service worker (padrões, migrações ao atualizar,
  chamada à API, contador de uso do tooltip).
- `src/pages/options/` — página de configurações.
- `src/pages/popup/` — popup (liga/desliga, original, cores, contexto da aula).
- `src/utils/request.ts` — cliente da API no formato OpenAI.
- `src/utils/defaults.ts` — prompt e contexto da aula padrão.
- `src/utils/languages.ts` — lista de idiomas e troca de `{source}`/`{target}`.

## Mudanças em relação ao original

**Uso**

- Padrões para Udemy + OpenRouter (`anthropic/claude-haiku-5.5`) e prompt para
  português do Brasil.
- Suporte à Coursera (1.1.0): legenda do player próprio dela e botão **PT** na
  barra.
- Download da legenda original completa da Udemy em SRT ou TXT (1.2.0; botão
  direito no **PT**).
- Seletor da legenda por `data-purpose` (as classes da Udemy mudam); instalações
  antigas migram sozinhas ao atualizar.
- Só a tradução por padrão, com o estilo e a largura da legenda da Udemy; original
  opcional.
- Botão **PT** na barra do player para ligar/desligar.
- **Contexto da aula** no popup, com padrão e **Restaurar padrão**.
- Tooltip do ícone com legendas, tokens e custo da sessão.
- Raciocínio do modelo desligado na OpenRouter.
- Idiomas de origem (automático, pelo detector do Chrome) e destino configuráveis;
  legenda já no idioma de destino não gera chamada.
- Interface (popup, opções) e mensagens em português; logs sem chinês; página de
  opções redesenhada; atalhos de provedor reduzidos a OpenRouter e OpenAI.

**Segurança e custo**

- Script de página restrito a `*.udemy.com` e `*.coursera.org` (antes rodava em
  todo site).
- Chave apagada quando a origem da URL base muda; aviso no campo.
- Botão **PT** ignora cliques de scripts da página.
- A legenda, o menu e o botão da extensão nunca são lidos como legenda (sem laço
  de retradução com seletor amplo) nem escondidos pelo estilo que oculta a original.
- Seletor inválido para a tradução; legenda que some cancela novas tentativas
  (no máximo 3) após falha de conexão.
- Permissões mínimas: só `storage`; HTTP só para `localhost`.

**Correções**

- Legendas repetidas/fora de ordem, traduções atrasadas sobrescrevendo a atual,
  script órfão após recarregar a extensão, `@` cortando traduções, erros da
  OpenRouter com HTTP 200, chave com espaços, mensagem clara para 401, cache
  invalidado ao trocar prompt/modelo/contexto, legenda em tela cheia do player,
  legenda e menu sempre dentro da janela, posição só salva por arraste real.

**Acessibilidade e telas**

- Páginas em `pt-BR`, campos com rótulo, engrenagem e menu de posição por teclado
  (Esc fecha), contraste AA em links, botões e textos secundários; popup sem
  barra de rolagem.

**Removidos**

- Página promocional do popup, painel DevTools, página de desenvolvimento
  ("Develop Navigation"), `<link rel="manifest">` inválido, runtime de hot reload no
  build de produção, código e arquivos sem uso e dependências sem uso (axios,
  cross-fetch, ky, md5, ollama, openai, uuid, jquery etc.). O zip caiu de 2,95 MB
  para cerca de 600 KB.

**Testes**

- 54 testes automatizados (Jest) para o script de página, o botão **PT**, o
  download da legenda, o service worker, o cliente da API e as opções.

## Problemas e sugestões

Abra uma [issue](https://github.com/cjdduarte/udemy-translate-ptbr/issues). O link
**Problemas?** do popup leva para lá.

## Créditos e licença

- Projeto original: [ChenYCL/chrome-extension-udemy-translate](https://github.com/ChenYCL/chrome-extension-udemy-translate),
  de ChenYCL e colaboradores, licença MIT. O ícone também é do projeto original.
- Adaptação para Udemy/PT-BR: Carlos Duarte.
- Licença: [MIT](LICENSE), com os avisos de copyright dos dois.
