# Diagnose: waarom start de Pi soms opnieuw op?

- `huispaneel-diag.sh` draait elke minuut (timer) en schrijft één regel naar `/var/log/huispaneel-diag.log`:
  uptime, load, vrij geheugen, swap (gebruik en in/uit per minuut), geheugen- en io-druk (PSI), temperatuur,
  onderspanning (`throttled`), wifi-signaal en de drie grootste processen.
- `huispaneel-diag-opstart.sh` draait bij het opstarten en noteert of de vorige sessie netjes eindigde.
  Zo niet, dan komen de laatste diagnose-, kernel- en systeemregels in `/var/log/huispaneel-diag-crash/`.
- Het paneel toont beide via `http://<pi>:8600/api/diag`.

Installeren: `sudo sh installeer.sh`. Verwijderen: `sudo systemctl disable --now huispaneel-diag.timer huispaneel-diag-opstart.service`.
