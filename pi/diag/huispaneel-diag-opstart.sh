#!/bin/sh
# Bij het opstarten: vastleggen hoe de vorige sessie eindigde. Netjes afgesloten of plotseling weg?
# Bij een plotseling einde gaan de laatste logregels van de vorige sessie naar een apart bestand.
LOG=/var/log/huispaneel-diag.log
DIR=/var/log/huispaneel-diag-crash
mkdir -p "$DIR"
last=$(journalctl -b -1 -n 1 --no-pager -o short-iso 2>/dev/null | tail -1 | cut -c1-25)
# Alleen het einde van de vorige sessie bekijken: "Stopped target" e.d. komen ook midden in een sessie voor.
if journalctl -b -1 -n 60 --no-pager 2>/dev/null | grep -q "Reached target.*\(Reboot\|Power-Off\|Power Off\|Shutdown\|Final Step\)\|systemd-shutdown\|Journal stopped"; then
  how=netjes
else
  how=PLOTSELING
  f="$DIR/$(date '+%F_%H%M').log"
  {
    echo "Vorige sessie eindigde plotseling. Laatste regel: $last"
    echo "--- laatste diagnoseregels ---"; tail -n 15 "$LOG" 2>/dev/null
    echo "--- kernel (laatste 40) ---"; journalctl -b -1 -k -n 40 --no-pager 2>/dev/null
    echo "--- systeem (laatste 80) ---"; journalctl -b -1 -n 80 --no-pager 2>/dev/null
  } > "$f"
  # hooguit 20 van deze bestanden bewaren
  ls -1t "$DIR"/*.log 2>/dev/null | tail -n +21 | xargs -r rm -f
fi
echo "$(date '+%F %T') === OPSTART: vorige sessie eindigde $how (laatste logregel: $last) ===" >> "$LOG"
