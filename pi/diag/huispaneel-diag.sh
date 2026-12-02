#!/bin/sh
# Huispaneel-diagnose: legt elke minuut de toestand van de Pi vast in één regel, om uit te zoeken
# waarom hij soms zonder nette afsluiting opnieuw opstart (geheugen, swap, temperatuur, wifi, ...).
# Alleen lezen; verandert niets aan het systeem.
LOG=/var/log/huispaneel-diag.log
STATE=/run/huispaneel-diag.state

ts=$(date '+%F %T')
up=$(cut -d' ' -f1 /proc/uptime | cut -d. -f1)
load=$(cut -d' ' -f1-3 /proc/loadavg)
memavail=$(awk '/^MemAvailable:/{print int($2/1024)}' /proc/meminfo)
swapused=$(awk '/^SwapTotal:/{t=$2} /^SwapFree:/{f=$2} END{print int((t-f)/1024)}' /proc/meminfo)

# swap in/uit sinds de vorige minuut (pagina's van 4 KB)
sin=$(awk '/^pswpin /{print $2}' /proc/vmstat); sout=$(awk '/^pswpout /{print $2}' /proc/vmstat)
din=0; dout=0
if [ -r "$STATE" ]; then
  read -r pin pout < "$STATE"
  din=$((sin - pin)); dout=$((sout - pout))
fi
echo "$sin $sout" > "$STATE"

temp=$(awk '{printf "%.1f", $1/1000}' /sys/class/thermal/thermal_zone0/temp 2>/dev/null)
thr=$(vcgencmd get_throttled 2>/dev/null | cut -d= -f2)
wifi=$(awk 'NR==3{gsub("\\.","",$4); print $4}' /proc/net/wireless 2>/dev/null)
if [ -z "$wifi" ]; then wifi=geen; else wifi="${wifi}dBm"; fi
# grootste processen naar RAM + swap samen (op deze Pi staat het meeste in swap)
top=$(for f in /proc/[0-9]*/status; do awk '/^Name:/{n=$2} /^VmRSS:/{r=$2} /^VmSwap:/{w=$2} END{if (r+w > 0) printf "%d %s %d %d\n", r+w, n, r/1024, w/1024}' "$f" 2>/dev/null; done | sort -rn | head -4 | awk '{printf "%s:%dM+%dMswap ", $2, $3, $4}')

line="$ts up=${up}s load=$load memvrij=${memavail}M swap=${swapused}M swapin=$din swapout=$dout temp=${temp}C throttled=$thr wifi=$wifi top=$top"
echo "$line" >> "$LOG"
sync "$LOG" 2>/dev/null

# Niet onbeperkt laten groeien: boven 4 MB de oudste helft weg (ongeveer 2 weken bewaard).
if [ "$(stat -c %s "$LOG")" -gt 4000000 ]; then
  tail -n 10000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
