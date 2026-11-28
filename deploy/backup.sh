#!/usr/bin/env bash
# A short maintenance outage guarantees database/documents agree for this single app.
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
umask 077
for executable in docker gzip tar sha256sum realpath flock; do lex_require "$executable"; done
root="$(lex_protected_root "${1:-$LEX_DEPLOY_DIR/backups}")"
# Validate key separation before stopping the service or creating a database dump.
lex_require_backup_key "$root" "${LEX_BACKUP_OFFSITE_DIR:-$root}"
keep="${LEX_BACKUP_KEEP:-30}"
[[ "$keep" =~ ^[1-9][0-9]{0,3}$ ]] && (( keep <= 3650 )) || lex_error 'LEX_BACKUP_KEEP deve ficar entre 1 e 3650.'
retention_days="$(lex_retention_days)"
exec 9>"$root/.backup.lock"
flock -n 9 || lex_error 'Outro backup está em andamento.'
stamp="$(date -u +%Y%m%d_%H%M%S)"
temporary="$root/.incomplete_$stamp"
complete="$root/lexmanager_$stamp"
lex_new_directory "$temporary"
[[ ! -e "$complete" ]] || lex_error 'Já existe um backup com esse horário.'
was_running=false
if lex_compose ps --status running --services | grep -Fxq app; then was_running=true; fi
resume() {
  local result=$?
  trap - EXIT
  if [[ "$was_running" = true ]]; then
    lex_compose start app || result=1
  fi
  if [[ "$result" != 0 ]]; then
    printf '%s\n' "Backup falhou; pasta incompleta preservada para diagnóstico: $temporary" >&2
  fi
  exit "$result"
}
trap resume EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ "$was_running" = true ]]; then lex_compose stop app; fi
lex_compose exec -T db sh -c '
  export MYSQL_PWD="$(cat /run/secrets/mysql_backup_password)"
  exec mysqldump --protocol=socket --user=lexmanager_backup --single-transaction \
    --skip-lock-tables --triggers --events --no-tablespaces --set-gtid-purged=OFF --hex-blob \
    --default-character-set=utf8mb4 lexmanager_express
' | gzip -c | lex_crypto encrypt-stdin "$temporary/banco.sql.gz.enc" banco.sql.gz
lex_compose run --rm --no-deps -T --entrypoint tar app \
  --exclude=./_temporarios -C /app/backend/arquivos_privados -cf - . | gzip -c | lex_crypto encrypt-stdin "$temporary/documentos.tar.gz.enc" documentos.tar.gz
tar -czf - -C "$LEX_DEPLOY_DIR" secrets production.env | lex_crypto encrypt-stdin "$temporary/secrets.tar.gz.enc" secrets.tar.gz
printf 'LexManagerBackupV2\n' >"$temporary/FORMAT"
(cd -- "$temporary" && sha256sum banco.sql.gz.enc documentos.tar.gz.enc secrets.tar.gz.enc >SHA256SUMS)
lex_verify_backup "$temporary"
mv -- "$temporary" "$complete"
if [[ "$was_running" = true ]]; then lex_compose start app; was_running=false; fi
# An external encrypted mount may be supplied by the operator. No remote credentials are stored here.
if [[ -n "${LEX_BACKUP_OFFSITE_DIR:-}" ]]; then
  lex_require mountpoint
  [[ -n "${LEX_BACKUP_OFFSITE_MOUNT:-}" ]] || lex_error 'Configure LEX_BACKUP_OFFSITE_MOUNT para comprovar que o destino externo esta montado.'
  mountpoint -q -- "$LEX_BACKUP_OFFSITE_MOUNT" || lex_error 'Volume externo ausente; copia externa recusada.'
  [[ "$LEX_BACKUP_OFFSITE_DIR/" = "${LEX_BACKUP_OFFSITE_MOUNT%/}/"* ]] || lex_error 'Destino externo deve ficar dentro do volume configurado.'
  offsite="$(lex_protected_root "$LEX_BACKUP_OFFSITE_DIR")"
  [[ "$offsite" != "$root" && "$offsite/" != "$root/"* && "$root/" != "$offsite/"* ]] || lex_error 'Cópia externa deve ficar fora do diretório local.'
  [[ ! -e "$offsite/$(basename -- "$complete")" ]] || lex_error 'Backup já existe na cópia externa.'
  cp -a -- "$complete" "$offsite/"
  lex_verify_backup "$offsite/$(basename -- "$complete")"
  lex_prune_backups "$offsite" "$keep" "$retention_days"
fi
lex_prune_backups "$root" "$keep" "$retention_days"
printf '%s\n' "Backup concluído: $complete"
