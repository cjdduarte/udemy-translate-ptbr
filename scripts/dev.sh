#!/usr/bin/env bash
# =====================================================================
# dev.sh — Udemy Translate PT-BR (extensao Chrome MV3; Node + webpack)
# Contrato de verbos: _governanca/PADRAO_SCRIPTS_SH.md §3 (UnidadeD)
#   dev.sh setup|up|check|build|update|status|stop|help   (sem argumento: help)
# Sem menu rico (dev-full.sh): poucos verbos, todos diretos.
# =====================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

green=$'\033[32m'; yellow=$'\033[33m'; red=$'\033[31m'; reset=$'\033[0m'
ok()   { printf '  %b[ OK ]%b %s\n'    "$green"  "$reset" "$*"; }
warn() { printf '  %b[ AVISO ]%b %s\n' "$yellow" "$reset" "$*"; }
err()  { printf '  %b[ ERRO ]%b %s\n'  "$red"    "$reset" "$*" >&2; }
die()  { err "$*"; exit 1; }
require_cmd() { command -v "$1" >/dev/null 2>&1 || die "'$1' nao encontrado. $2"; }
need_npm() { require_cmd npm "Instale o Node.js 24 (inclui npm)."; }

v_setup() {
  need_npm
  ( cd "$ROOT_DIR" && npm ci )
  ok "dependencias instaladas (package-lock.json)"
}

# build de desenvolvimento em build/, recompilado a cada alteracao
v_up() {
  need_npm
  cd "$ROOT_DIR"
  exec npm start
}

# gate: testes e tipos; qualquer falha sai != 0
v_check() {
  need_npm
  local failed=0
  if ( cd "$ROOT_DIR" && CI=true node scripts/test.js --watchAll=false ); then
    ok "testes (Jest)"
  else
    err "testes (Jest)"; failed=1
  fi
  if ( cd "$ROOT_DIR" && npx --no-install tsc --noEmit -p . ); then
    ok "tipos (tsc)"
  else
    err "tipos (tsc)"; failed=1
  fi
  [[ "$failed" -eq 0 ]] || die "check falhou"
  ok "check aprovado"
}

# build/ + release/Udemy_Translate_PT-BR-v<versao>.zip
v_build() {
  need_npm
  ( cd "$ROOT_DIR" && npm run build )
}

v_update() { bash "$ROOT_DIR/scripts/check-updates.sh" report; }

v_status() {
  printf 'Node: %s\n' "$(node --version 2>/dev/null || echo 'ausente')"
  printf 'npm:  %s\n' "$(npm --version 2>/dev/null || echo 'ausente')"
  if [[ -d "$ROOT_DIR/node_modules" ]]; then ok "node_modules presente"; else warn "node_modules ausente (rode: dev.sh setup)"; fi
  if [[ -f "$ROOT_DIR/build/manifest.json" ]]; then
    ok "build/ gerado: versao $(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT_DIR/build/manifest.json")"
  else
    warn "build/ ausente (rode: dev.sh build)"
  fi
}

v_stop() { warn "sem processo gerenciado: 'dev.sh up' roda em primeiro plano; encerre no proprio terminal."; }

v_help() {
  cat <<'EOF'
Udemy Translate PT-BR — scripts/dev.sh <verbo>
  setup   instala as dependencias (npm ci)
  up      build de desenvolvimento com recompilacao (npm start)
  check   testes (Jest) + tipos (tsc); falha se algum falhar
  build   build de producao + zip em release/
  update  relatorio de dependencias desatualizadas (check-updates.sh report)
  status  toolchain, node_modules e versao do build
  stop    nada a parar (up roda em primeiro plano)
EOF
}

case "${1:-help}" in
  setup)  v_setup ;;
  up)     v_up ;;
  check)  v_check ;;
  build)  v_build ;;
  update) v_update ;;
  status) v_status ;;
  stop)   v_stop ;;
  help|-h|--help) v_help ;;
  *) die "verbo desconhecido: $1 (use: dev.sh help)" ;;
esac
