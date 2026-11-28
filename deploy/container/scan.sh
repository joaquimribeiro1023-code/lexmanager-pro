#!/bin/sh
set -eu
# --stream sends bytes over the private network; clamd never receives local paths.
exec /usr/bin/clamdscan --config-file=/etc/clamav/lexmanager-client.conf --stream "$@"
