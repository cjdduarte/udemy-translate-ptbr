# VERSIONS — Udemy Translate PT-BR

Regra: nunca assumir versão por memória. Antes de fixar, atualizar ou sugerir
versão de lib, runtime ou API, consultar a fonte oficial e registrar fonte +
data. Relatório atual: `scripts/dev.sh update`.

## Runtime e toolchain

| Item | Versão | Fonte | Data consulta | Observação |
|---|---|---|---|---|
| Node.js | 24.x (testado 24.22.3) | https://nodejs.org/dist/index.json | 2026-12-17 | Linha 24 é LTS (Krypton); última 24.24.0. |
| npm | 11.21.3 (testado) | `npm --version` local | 2026-12-17 | Vem com o Node. |
| TypeScript | 4.9.5 | registro npm (`npm outdated`) | 2026-12-17 | Última: 7.0.2 (major). |
| webpack | 5.113.0 | registro npm (`npm outdated`) | 2026-12-17 | Em dia. Config do Create React App ejetado. |
| Jest | 27.5.1 | registro npm (`npm outdated`) | 2026-12-17 | Última: 30.5.2 (major). |

## Dependências do projeto

| Pacote | Versão | Tipo | Fonte | Data consulta | Status |
|---|---|---|---|---|---|
| antd | 4.24.16 | runtime | registro npm | 2026-12-17 | Última 6.7.4 (major pendente). |
| @ant-design/icons | 5.6.1 | runtime | registro npm | 2026-12-17 | Última 6.3.4 (major pendente). |
| react / react-dom | 18.3.1 | runtime | registro npm | 2026-12-17 | Última 19.3.1 (major pendente). |
| react-color | 2.19.3 | runtime | registro npm | 2026-12-17 | Em dia. |
| lodash | 4.18.1 | runtime | registro npm | 2026-12-17 | Em dia (após `npm audit fix`). |

## Segurança

`npm audit --omit=dev` em 2026-12-17: 0 vulnerabilidades. As restantes estão
nas dependências de desenvolvimento (toolchain do Create React App) e só saem
com upgrades major.
