#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/lib.sh"
lex_require curl
[[ $# -eq 1 && "$1" = https://* ]] || lex_error 'Uso: bash deploy/check-health.sh https://dominio-configurado'
for endpoint in health ready; do
  if ! curl --fail --silent --show-error --max-time 15 --output /dev/null "${1%/}/api/v1/$endpoint"; then
    logger -t lexmanager-health "Falha no endpoint $endpoint" || true
    if [[ -n "${LEX_HEALTH_ALERT_HOOK:-}" && -x "$LEX_HEALTH_ALERT_HOOK" ]]; then "$LEX_HEALTH_ALERT_HOOK" "$endpoint"; fi
    exit 1
  fi
done
printf '%s\n' 'Saúde e estrutura disponíveis por HTTPS.'
