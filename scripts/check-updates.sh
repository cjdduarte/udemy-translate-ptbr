#!/usr/bin/env bash
# =====================================================================
# check-updates.sh — dependencias npm desatualizadas do Udemy Translate PT-BR
# Contrato: _governanca/PADRAO_SCRIPTS_SH.md §7 e politica §7.1 (UnidadeD)
#   report (padrao): somente leitura; e o que 'dev.sh update' chama
#   interactive: escolhe SAFE (patch/minor) e MAJOR em etapas separadas,
#                confirma, aplica com npm install e oferece o gate (dev.sh check)
# =====================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

green=$'\033[32m'; yellow=$'\033[33m'; red=$'\033[31m'; cyan=$'\033[36m'; reset=$'\033[0m'
ok()      { printf '  %b[ OK ]%b %s\n'    "$green"  "$reset" "$*"; }
warn()    { printf '  %b[ AVISO ]%b %s\n' "$yellow" "$reset" "$*"; }
die()     { printf '  %b[ ERRO ]%b %s\n'  "$red"    "$reset" "$*" >&2; exit 1; }
section() { printf '\n%b==> %s%b\n' "$cyan" "$*" "$reset"; }
require_cmd() { command -v "$1" >/dev/null 2>&1 || die "'$1' nao encontrado. $2"; }

MODE="${1:-report}"
case "$MODE" in
  report|interactive) ;;
  -h|--help|help) echo "Uso: check-updates.sh [report|interactive]  (padrao: report)"; exit 0 ;;
  *) die "modo desconhecido: $MODE (use report ou interactive)" ;;
esac

require_cmd npm "Instale o Node.js 24 (inclui npm)."
require_cmd jq "necessario para ler a saida JSON do npm."

# major real, ou minor de pacote 0.x (§7.1 regra 2)
is_major() {
  local cur="$1" new="$2"
  [[ "${cur%%.*}" != "${new%%.*}" ]] && return 0
  [[ "${cur%%.*}" == 0 && "$(cut -d. -f2 <<<"$cur")" != "$(cut -d. -f2 <<<"$new")" ]]
}

# linhas "nome<TAB>atual<TAB>ultima<TAB>flags do npm install"
SAFE=(); MAJOR=(); MISSING=()

load_outdated() {
  local out rc=0 err_file err_tail
  err_file="$(mktemp)"
  # uma chamada agregada (§7.1 regra 6); sai com 1 quando ha pacote desatualizado
  out="$(cd "$ROOT_DIR" && npm outdated --json 2>"$err_file")" || rc=$?
  err_tail="$(tail -n 5 "$err_file")"; rm -f "$err_file"
  [[ "$rc" -le 1 ]] || die "npm outdated falhou (codigo $rc): ${err_tail:-sem mensagem}"
  [[ -n "$out" ]] || out='{}'
  jq -e 'type == "object"' <<<"$out" >/dev/null 2>&1 \
    || die "npm outdated devolveu saida inesperada: ${err_tail:-$(head -c 200 <<<"$out")}"
  if jq -e '(.error | type == "object") and ((.error | has("current") or has("latest")) | not)' <<<"$out" >/dev/null; then
    die "npm outdated falhou: $(jq -r '.error.summary // (.error | tostring)' <<<"$out")"
  fi
  local tsv name cur wanted latest kind spec flags
  tsv="$(jq -r --slurpfile pkg "$ROOT_DIR/package.json" '
      to_entries[] | .key as $n | .value
      | [$n, (.current // "null"), (.wanted // "null"), (.latest // "null"),
         (if $pkg[0].devDependencies[$n] then "dev" else "prod" end),
         ($pkg[0].dependencies[$n] // $pkg[0].devDependencies[$n] // "-")] | @tsv' <<<"$out")" \
    || die "npm outdated devolveu JSON em formato inesperado"
  while IFS=$'\t' read -r name cur wanted latest kind spec; do
    [[ -n "$name" ]] || continue
    if [[ "$cur" == null ]]; then MISSING+=("$name"); continue; fi
    [[ "$latest" != null && "$latest" != "$cur" ]] || continue
    flags=""
    [[ "$kind" == dev ]] && flags+=" --save-dev"
    # pin (§7.1 regra 3): versao exata no package.json, ou travada pelo range (atual == wanted), segue exata
    if [[ "$spec" =~ ^[0-9] || "$cur" == "$wanted" ]]; then flags+=" --save-exact"; fi
    if is_major "$cur" "$latest"; then
      MAJOR+=("$name"$'\t'"$cur"$'\t'"$latest"$'\t'"$flags")
    else
      SAFE+=("$name"$'\t'"$cur"$'\t'"$latest"$'\t'"$flags")
    fi
  done <<<"$tsv"
}

print_rows() {  # <titulo> <linhas...>
  local title="$1"; shift
  [[ $# -gt 0 ]] || return 0
  printf '  %s\n' "$title"
  local i=1 r name cur latest flags
  for r in "$@"; do
    IFS=$'\t' read -r name cur latest flags <<<"$r"
    printf '    %2d) %-34s %-10s -> %s\n' "$i" "$name" "$cur" "$latest"
    i=$((i + 1))
  done
}

PICKED=()
pick() {  # <linhas...> -> PICKED
  PICKED=()
  [[ $# -gt 0 ]] || return 0
  local answer k
  printf 'Numeros a aplicar (ex.: 1 3), "a" para todos, Enter para nenhum: '
  read -r answer || answer=""
  [[ -n "$answer" ]] || return 0
  if [[ "$answer" == a ]]; then PICKED=("$@"); return 0; fi
  local rows=("$@")
  for k in $answer; do
    [[ "$k" =~ ^[0-9]+$ ]] && (( k >= 1 && k <= ${#rows[@]} )) || die "opcao invalida: $k"
    PICKED+=("${rows[k - 1]}")
  done
}

APPLIED=0
apply_picked() {
  [[ ${#PICKED[@]} -gt 0 ]] || return 0
  local confirm
  printf 'Aplicar %d pacote(s)? Digite "sim" para confirmar: ' "${#PICKED[@]}"
  read -r confirm || confirm=""
  [[ "$confirm" == sim ]] || { warn "nada aplicado"; return 0; }
  # um npm install por combinacao de flags (dev/exato); chave com prefixo porque ela pode ser vazia
  declare -A groups=()
  local r name cur latest flags key
  for r in "${PICKED[@]}"; do
    IFS=$'\t' read -r name cur latest flags <<<"$r"
    groups["k$flags"]+=" $name@$latest"
  done
  for key in "${!groups[@]}"; do
    # shellcheck disable=SC2086 # flags e pacotes separados por espaco de proposito
    ( cd "$ROOT_DIR" && npm install ${key#k} ${groups[$key]} )
  done
  APPLIED=1
  ok "aplicado"
}

main() {
  section "npm $(npm --version) — check-updates ($MODE)"
  load_outdated
  if [[ ${#SAFE[@]} -eq 0 && ${#MAJOR[@]} -eq 0 && ${#MISSING[@]} -eq 0 ]]; then
    ok "nenhuma dependencia desatualizada"
    return 0
  fi
  print_rows "SAFE (patch/minor):" "${SAFE[@]}"
  print_rows "${yellow}MAJOR (breaking em potencial; minor de 0.x conta):${reset}" "${MAJOR[@]}"
  if [[ ${#MISSING[@]} -gt 0 ]]; then
    warn "declarado mas nao instalado (rode: dev.sh setup): ${MISSING[*]}"
  fi
  [[ "$MODE" == interactive ]] || return 0

  if [[ ${#SAFE[@]} -gt 0 ]]; then
    section "Aplicar SAFE"
    pick "${SAFE[@]}"
    apply_picked
  fi
  if [[ ${#MAJOR[@]} -gt 0 ]]; then
    section "Aplicar MAJOR (leia o changelog de cada pacote antes)"
    pick "${MAJOR[@]}"
    apply_picked
  fi
  if [[ "$APPLIED" -eq 1 ]]; then
    local answer
    printf 'Rodar o gate agora (dev.sh check)? [s/N] '
    read -r answer || answer=""
    if [[ "$answer" == s ]]; then bash "$ROOT_DIR/scripts/dev.sh" check; fi
  fi
}

main
