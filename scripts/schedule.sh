#!/bin/bash
# Управление расписанием сбора вакансий.
#
#   ./scripts/schedule.sh install      поставить задание в cron (09:40 ежедневно)
#   ./scripts/schedule.sh uninstall    снять задание
#   ./scripts/schedule.sh run          прогнать один сбор прямо сейчас
#   ./scripts/schedule.sh status       состояние: cron, последний запуск, лог
#   ./scripts/schedule.sh logs         хвост лога
#   ./scripts/schedule.sh doctor       проверить, видит ли cron рабочую папку
#
# Важно: cron на macOS не имеет доступа к ~/Desktop без Full Disk Access.
# doctor показывает это одной строкой, лечится в настройках приватности.

set -uo pipefail

REPO="/Users/nikitaboarkin/Desktop/00 ide/00 portfolio/vacancy-map"
PYTHON="/usr/local/bin/python3"
LOG="$HOME/Library/Logs/vacancy-map.log"
STATUS="$HOME/Library/Application Support/vacancy-map/status.json"
MARK="# vacancy-map daily collection"
CRON_LINE="40 9 * * * $PYTHON \"$REPO/scripts/daily.py\" >> \"$LOG\" 2>&1 $MARK"

verb="${1:-status}"

case "$verb" in
  install)
    if crontab -l 2>/dev/null | grep -qF "$MARK"; then
      echo "задание уже стоит:"; crontab -l | grep -F "$MARK"
      exit 0
    fi
    (crontab -l 2>/dev/null; echo "$CRON_LINE") | crontab -
    echo "поставлено:"
    crontab -l | grep -F "$MARK"
    "$0" doctor
    ;;

  uninstall)
    (crontab -l 2>/dev/null | grep -vF "$MARK") | crontab -
    echo "задание снято"
    ;;

  run)
    "$PYTHON" "$REPO/scripts/daily.py" 2>&1 | tee -a "$LOG"
    ;;

  status)
    echo "=== cron ==="
    crontab -l 2>/dev/null | grep -F "$MARK" || echo "задания нет (schedule.sh install)"
    echo
    echo "=== последний запуск ==="
    if [ -f "$STATUS" ]; then
      "$PYTHON" - "$STATUS" <<'PY'
import json, sys
from datetime import datetime, timedelta

data = json.load(open(sys.argv[1]))
state = "успех" if data.get("ok") else "ошибка"
print(f"{data.get('finished')} — {state}, {data.get('duration')} с")
try:
    age = datetime.now() - datetime.strptime(data["finished"], "%Y-%m-%d %H:%M:%S")
    if age > timedelta(hours=27):
        print(f"  ВНИМАНИЕ: запусков не было {age.days} дн. — cron молчит, смотри schedule.sh doctor")
except Exception:
    pass
for step in data.get("steps", []):
    detail = ", ".join(f"{k}={v}" for k, v in step.items() if k != "step")
    print(f"  {step['step']}: {detail or 'ok'}")
if data.get("error"):
    print(f"  ошибка: {data['error']}")
PY
    else
      echo "ещё не запускалось"
    fi
    echo
    echo "=== лог ==="
    [ -f "$LOG" ] && tail -5 "$LOG" || echo "лога нет"
    ;;

  logs)
    tail -40 "$LOG" 2>/dev/null || echo "лога нет"
    ;;

  doctor)
    probe="/tmp/vacancy-map-probe.$$"
    (crontab -l 2>/dev/null; echo "* * * * * /bin/ls \"$REPO\" > $probe 2>&1") | crontab -
    echo "жду запуска cron (до 70 с)…"
    for _ in $(seq 1 70); do [ -s "$probe" ] && break; sleep 1; done
    (crontab -l 2>/dev/null | grep -vF "$probe") | crontab -
    if [ ! -s "$probe" ]; then
      echo "cron не отработал за 70 с — задание не запускается"
    elif grep -qi "operation not permitted" "$probe"; then
      echo "cron не имеет доступа к рабочей папке (~/Desktop защищён TCC)."
      echo "Лечится так: Системные настройки → Конфиденциальность и безопасность →"
      echo "Полный доступ к диску → «+» → ⌘⇧G → /usr/sbin/cron → включить."
    else
      echo "cron видит рабочую папку:"
      head -3 "$probe"
    fi
    rm -f "$probe"
    ;;

  *)
    echo "неизвестная команда: $verb"
    echo "install | uninstall | run | status | logs | doctor"
    exit 2
    ;;
esac
