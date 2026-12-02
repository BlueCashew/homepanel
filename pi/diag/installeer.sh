#!/bin/sh
# Installeert de diagnose-logging. Draai met: sudo sh installeer.sh
set -e
D=$(cd "$(dirname "$0")" && pwd)
install -m 755 "$D/huispaneel-diag.sh" "$D/huispaneel-diag-opstart.sh" /usr/local/sbin/
install -m 644 "$D/huispaneel-diag.service" "$D/huispaneel-diag.timer" "$D/huispaneel-diag-opstart.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now huispaneel-diag.timer
systemctl enable huispaneel-diag-opstart.service
/usr/local/sbin/huispaneel-diag.sh
echo "Geinstalleerd. Laatste regel:"; tail -n 1 /var/log/huispaneel-diag.log
