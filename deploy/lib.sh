#!/usr/bin/env bash
# Shared by host maintenance scripts. Never source production.env as shell code.
set -Eeuo pipefail
LEX_DEPLOY_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
LEX_PROJECT_DIR="$(dirname -- "$LEX_DEPLOY_DIR")"
lex_compose() { docker compose --env-file "$LEX_DEPLOY_DIR/production.env" -f "$LEX_PROJECT_DIR/compose.yaml" "$@"; }
lex_error() { printf '%s\n' "$*" >&2; exit 1; }
lex_require() { command -v "$1" >/dev/null 2>&1 || lex_error "Comando necessário: $1"; }
lex_crypto() { node "$LEX_PROJECT_DIR/backend/scripts/backup-crypto.mjs" "$@"; }
lex_require_backup_key() {
  lex_require node
  [[ -n "${BACKUP_ENCRYPTION_KEY_FILE:-}" ]] || lex_error 'Configure BACKUP_ENCRYPTION_KEY_FILE fora do backup e de deploy/secrets.'
  lex_crypto check-key "$@" "$LEX_DEPLOY_DIR/secrets"
}
lex_new_directory() {
  local directory="$1"
  [[ ! -e "$directory" && ! -L "$directory" ]] || lex_error "O destino já existe: $directory"
  mkdir -m 700 -- "$directory"
}
lex_protected_root() {
  local directory="$1"
  [[ "$directory" = /* && "$directory" != / && ! -L "$directory" ]] || lex_error 'Use um diretório absoluto dedicado, sem link simbólico.'
  mkdir -p -m 700 -- "$directory"
  local canonical
  canonical="$(realpath -e -- "$directory")"
  [[ "$canonical" = "${directory%/}" ]] || lex_error 'O diretório de backup contém links ou componentes relativos.'
  chmod 700 -- "$canonical"
  printf '%s\n' "$canonical"
}
lex_retention_days() {
  local line value='' count=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" =~ ^BACKUP_RETENCAO_DIAS=([0-9]{1,4})[[:space:]]*$ ]]; then
      value="${BASH_REMATCH[1]}"
      count=$((count + 1))
    fi
  done <"$LEX_DEPLOY_DIR/production.env"
  [[ "$count" = 1 && "$value" =~ ^[1-9][0-9]*$ ]] || lex_error 'Configure uma unica linha BACKUP_RETENCAO_DIAS=N (1 a 3650) em production.env.'
  (( value <= 3650 )) || lex_error 'BACKUP_RETENCAO_DIAS excede 3650.'
  printf '%s\n' "$value"
}
lex_verify_backup() {
  local directory="$1" line name format pattern
  declare -A seen=()
  [[ -f "$directory/FORMAT" && ! -L "$directory/FORMAT" ]] || lex_error 'Formato de backup ausente/invalido.'
  format="$(cat -- "$directory/FORMAT")"
  case "$format" in
    LexManagerBackupV1) pattern='(banco\.sql\.gz|documentos\.tar\.gz|secrets\.tar\.gz)' ;;
    LexManagerBackupV2) pattern='(banco\.sql\.gz\.enc|documentos\.tar\.gz\.enc|secrets\.tar\.gz\.enc)'; lex_require_backup_key "$directory" ;;
    *) lex_error 'Formato de backup desconhecido.' ;;
  esac
  [[ -f "$directory/SHA256SUMS" && ! -L "$directory/SHA256SUMS" ]] || lex_error 'Manifesto de integridade ausente/invalido.'
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^[a-fA-F0-9]{64}[[:space:]][[:space:]]$pattern$ ]] || lex_error 'Manifesto contem arquivo ou formato nao permitido.'
    name="${BASH_REMATCH[1]}"
    [[ -z "${seen[$name]:-}" && -f "$directory/$name" && ! -L "$directory/$name" ]] || lex_error 'Backup duplicado, ausente ou link simbolico.'
    seen[$name]=1
  done <"$directory/SHA256SUMS"
  [[ "${#seen[@]}" = 3 ]] || lex_error 'Backup deve incluir banco, documentos e segredos no manifesto.'
  (cd -- "$directory" && sha256sum --check --strict SHA256SUMS)
  if [[ "$format" = LexManagerBackupV2 ]]; then
    for name in banco.sql.gz documentos.tar.gz secrets.tar.gz; do lex_crypto verify "$directory/$name.enc" "$name"; done
  fi
}
lex_prune_backups() {
  local directory="$1" keep="$2" days="$3" snapshot candidate timestamp created count=0
  local cutoff=$(( $(date -u +%s) - days * 86400 ))
  local snapshots=()
  mapfile -t snapshots < <(find "$directory" -mindepth 1 -maxdepth 1 -type d -name 'lexmanager_*' -printf '%f\n' | sort -r)
  for snapshot in "${snapshots[@]}"; do
    [[ "$snapshot" =~ ^lexmanager_[0-9]{8}_[0-9]{6}$ ]] || continue
    candidate="$directory/$snapshot"
    [[ ! -L "$candidate" && -f "$candidate/FORMAT" && ! -L "$candidate/FORMAT" ]] || continue
    [[ "$(cat -- "$candidate/FORMAT")" =~ ^LexManagerBackupV[12]$ ]] || continue
    timestamp="${snapshot#lexmanager_}"
    created="$(date -u -d "${timestamp:0:4}-${timestamp:4:2}-${timestamp:6:2} ${timestamp:9:2}:${timestamp:11:2}:${timestamp:13:2}" +%s)" || continue
    count=$((count + 1))
    # Maximum count is additional to the maximum age; neither keeps expired copies.
    if (( count > keep || created < cutoff )); then rm -rf --one-file-system -- "$candidate"; fi
  done
}
