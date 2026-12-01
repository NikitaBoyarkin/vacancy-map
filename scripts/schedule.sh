#!/bin/bash
# Управление расписанием сбора вакансий через launchd.
#
#   ./scripts/schedule.sh install      поставить задание (ежедневно 09:40)
#   ./scripts/schedule.sh uninstall    снять задание
#   ./scripts/schedule.sh run          прогнать один сбор прямо сейчас
#   ./scripts/schedule.sh status       состояние: агент, последний запуск, лог
#   ./scripts/schedule.sh logs         хвост лога
#   ./scripts/schedule.sh doctor       проверить агент, доступ к папке и DNS
#
# Почему launchd, а не cron: cron на macOS живёт вне пользовательской сессии и
# 30.11–01.12 падал с "nodename nor servname provided" — без DNS сбор молча
# оставлял пустой снимок. LaunchAgent запускается в сессии пользователя, имеет
# сеть и догоняет пропущенный запуск после пробуждения.
#
# Старую cron-строку install снимает сам, чтобы не было двух расписаний.

set -uo pipefail

REPO="/Users/nikitaboarkin/Desktop/00 ide/00 portfolio/vacancy-map"
PYTHON="/usr/local/bin/python3"
LABEL="com.nikitaboarkin.vacancy-map"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/vacancy-map.log"
STATUS="$HOME/Library/Application Support/vacancy-map/status.json"
MARK="# vacancy-map daily collection"
DOMAIN="gui/$(id -u)"

verb="${1:-status}"

write_plist() {
  mkdir -p "$(dirname "$PLIST")"
  cat > "$PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$PYTHON</string>
    <string>$REPO/scripts/daily.py</string>
  </array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>9</integer>
    <key>Minute</key><integer>40</integer>
  </dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
PLIST_EOF
}

case "$verb" in
  install)
    write_plist
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    if launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null; then
      echo "поставлено: $PLIST"
    else
      echo "launchctl не принял задание — проверь $PLIST вручную"
      exit 1
    fi
    if crontab -l 2>/dev/null | grep -qF "$MARK"; then
      (crontab -l | grep -vF "$MARK") | crontab -
      echo "старая cron-строка снята"
    fi
    "$0" doctor
    ;;

  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    rm -f "$PLIST"
    (crontab -l 2>/dev/null | grep -vF "$MARK") | crontab - 2>/dev/null
    echo "задание снято"
    ;;

  run)
    "$PYTHON" "$REPO/scripts/daily.py" 2>&1 | tee -a "$LOG"
    ;;

  status)
    echo "=== launchd ==="
    if launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -q "state ="; then
      launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -E "state =|last exit|runs =" | sed 's/^[[:space:]]*/  /'
    else
      echo "агента нет (schedule.sh install)"
    fi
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
        print(f"  ВНИМАНИЕ: запусков не было {age.days} дн. — смотри schedule.sh doctor")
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
    ok=1
    if launchctl print "$DOMAIN/$LABEL" 2>/dev/null | grep -q "state ="; then
      echo "агент загружен: $LABEL"
    else
      echo "агент не загружен — schedule.sh install"
      ok=0
    fi
    if [ -r "$REPO/scripts/daily.py" ]; then
      echo "рабочая папка доступна"
    else
      echo "нет доступа к $REPO — дай терминалу «Полный доступ к диску»"
      ok=0
    fi
    "$PYTHON" - <<'PY'
import socket, sys
try:
    socket.getaddrinfo("hh.ru", 443)
    print("DNS резолвит hh.ru")
except OSError as error:
    print(f"DNS не резолвит hh.ru: {error}")
    sys.exit(1)
PY
    [ "$ok" = 1 ] || exit 1
    ;;

  *)
    echo "неизвестная команда: $verb"
    echo "install | uninstall | run | status | logs | doctor"
    exit 2
    ;;
esac
