#!/usr/bin/env bash
# Restore only into a NEW verification database and NEW directory; never overwrite production.
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
umask 077
for executable in docker gzip tar sha256sum realpath; do lex_require "$executable"; done
[[ $# -ge 2 && $# -le 3 ]] || lex_error 'Uso: bash deploy/restore.sh /backup/lexmanager_AAAAMMDD_HHMMSS lexmanager_restore_nome [--permitir-legado]'
[[ $# -eq 2 || "$3" = --permitir-legado ]] || lex_error 'Opção de restauração inválida.'
backup="$(realpath -e -- "$1")"
database="$2"
[[ "$database" =~ ^lexmanager_restore_[A-Za-z0-9_]+$ ]] || lex_error 'Banco novo deve começar com lexmanager_restore_.'
(( ${#database} <= 64 )) || lex_error 'Nome do banco excede 64 caracteres.'
[[ -f "$backup/FORMAT" && ! -L "$backup/FORMAT" ]] || lex_error 'Formato de backup inválido.'
format="$(cat -- "$backup/FORMAT")"
[[ "$format" != LexManagerBackupV1 || "${3:-}" = --permitir-legado ]] || lex_error 'Backup antigo sem criptografia: use --permitir-legado explicitamente.'
lex_verify_backup "$backup"
# All encrypted archives are authenticated before a database or extraction directory is created.
working="$backup"
temporary=''
cleanup() {
  local result=$?
  trap - EXIT
  if [[ -n "$temporary" && "$temporary" = "$backup"/.restore_* && -d "$temporary" && ! -L "$temporary" ]]; then rm -rf --one-file-system -- "$temporary"; fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ "$format" = LexManagerBackupV2 ]]; then
  temporary="$(mktemp -d "$backup/.restore_XXXXXXXX")"
  chmod 700 -- "$temporary"
  for archive in banco.sql.gz documentos.tar.gz secrets.tar.gz; do
    lex_crypto decrypt "$backup/$archive.enc" "$temporary/$archive" "$archive"
  done
  working="$temporary"
fi
gzip -t "$working/banco.sql.gz"
# Only known archives/relative paths are accepted before extraction.
entries="$(tar -tzf "$working/documentos.tar.gz")"
types="$(tar -tvzf "$working/documentos.tar.gz")"
while IFS= read -r entry; do
  [[ "$entry" != /* && ! "$entry" =~ (^|/)\.\.(/|$) ]] || lex_error 'Arquivo com caminho inseguro no backup.'
done <<<"$entries"
while IFS= read -r entry; do
  [[ "$entry" = d* || "$entry" = -* ]] || lex_error 'Links e entradas especiais nao sao aceitos no backup.'
done <<<"$types"
destination="$backup/documentos_restaurados_$(date -u +%Y%m%d_%H%M%S)"
lex_new_directory "$destination"
lex_compose exec -T db sh -c '
  export MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"
  exec mysql --protocol=socket -uroot --default-character-set=utf8mb4
' <<<"CREATE DATABASE \`$database\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
# CREATE DATABASE fails if the destination already exists. Never DROP DATABASE.
gzip -dc "$working/banco.sql.gz" | lex_compose exec -T db sh -c '
  export MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"
  exec mysql --protocol=socket -uroot --default-character-set=utf8mb4 "$1"
' sh "$database"
tar --no-same-owner --no-same-permissions --keep-old-files -xzf "$working/documentos.tar.gz" -C "$destination"
printf '%s\n' "Conferência restaurada: banco $database; documentos $destination"
printf '%s\n' 'O aplicativo continua apontando para o banco original. Segredos não foram substituídos.'
