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
psi_some=$(awk '/^some/{sub("avg10=","",$2); print $2}' /proc/pressure/memory 2>/dev/null)
psi_full=$(awk '/^full/{sub("avg10=","",$2); print $2}' /proc/pressure/memory 2>/dev/null)
io_full=$(awk '/^full/{sub("avg10=","",$2); print $2}' /proc/pressure/io 2>/dev/null)

# swap in/uit sinds de vorige minuut (pagina's)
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
top=$(ps -eo rss,comm --sort=-rss | awk 'NR>1 && NR<=4{printf "%s:%dM ", $2, $1/1024}')

line="$ts up=${up}s load=$load memvrij=${memavail}M swap=${swapused}M swapin=$din swapout=$dout psi_mem=$psi_some/$psi_full psi_io=$io_full temp=${temp}C throttled=$thr wifi=$wifi top=$top"
echo "$line" >> "$LOG"
sync "$LOG" 2>/dev/null

# Niet onbeperkt laten groeien: boven 4 MB de oudste helft weg (ongeveer 2 weken bewaard).
if [ "$(stat -c %s "$LOG")" -gt 4000000 ]; then
  tail -n 10000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
