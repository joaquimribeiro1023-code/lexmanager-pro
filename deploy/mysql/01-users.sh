#!/bin/sh
# First initialization of an EMPTY MySQL volume only. No application tables here.
set -eu
app_password=$(cat /run/secrets/mysql_app_password)
backup_password=$(cat /run/secrets/mysql_backup_password)
case "$app_password:$backup_password" in
  *[!a-f0-9:]*) echo 'Senhas bootstrap devem ser hexadecimais geradas pelo setup.' >&2; exit 1 ;;
esac
[ "${#app_password}" -eq 64 ] && [ "${#backup_password}" -eq 64 ] || exit 1
export MYSQL_PWD="$(cat /run/secrets/mysql_root_password)"
mysql --protocol=socket -uroot <<SQL
CREATE USER 'lexmanager_app'@'%' IDENTIFIED BY '$app_password';
GRANT SELECT, INSERT, UPDATE, DELETE ON lexmanager_express.* TO 'lexmanager_app'@'%';
CREATE USER 'lexmanager_backup'@'localhost' IDENTIFIED BY '$backup_password';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT ON lexmanager_express.* TO 'lexmanager_backup'@'localhost';
SQL
unset MYSQL_PWD app_password backup_password
