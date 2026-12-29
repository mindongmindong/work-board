#!/bin/bash
# Report to the work board from any agent or person (plain mode):
#   board.sh status <card> "[step] one line"   progress; a [step] tag that the card's kind has moves the card there
#   board.sh done   <card> "result"            finished: the card reads 「팀장 확인 중」 and the lead is told
#   board.sh ask    <card> "question"          a question for the lead (shown on the card and delivered to the lead)
#   board.sh doctor                            is everything connected? one line per link (exit 1: a needed one is not)
#   board.sh lead                              run in the lead's window (orca mode): records it as the lead's
# The reporter's name is BOARD_WHO, otherwise the git worktree folder (or the current folder) it runs in.
# The board is BOARD_URL, otherwise http://127.0.0.1:<port in config.json beside this file, default 7050>.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
usage() { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
case "${1:-}" in doctor|lead) exec python3 "$HERE/connect.py" "$@";; esac
[ $# -ge 3 ] || usage
TYPE="$1"; CARD="$2"; shift 2; TEXT="$*"
case "$TYPE" in status|done|ask) ;; *) usage;; esac
case "$CARD" in ''|*[!0-9]*) echo "카드 번호는 숫자여야 합니다: $CARD" >&2; exit 2;; esac
TOP="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
WHO="${BOARD_WHO:-$(basename "$TOP")}"
if [ -z "${BOARD_URL:-}" ]; then
  PORT="$(python3 -c 'import json,sys
try: print(json.load(open(sys.argv[1])).get("port") or 7050)
except Exception: print(7050)' "$HERE/config.json")"
  BOARD_URL="http://127.0.0.1:$PORT"
fi
python3 -c 'import json,sys;print(json.dumps({"type":sys.argv[1],"card":int(sys.argv[2]),"text":sys.argv[3],"who":sys.argv[4],"path":sys.argv[5]}))' \
  "$TYPE" "$CARD" "$TEXT" "$WHO" "$TOP" \
  | curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-binary @- "$BOARD_URL/agent" > "${TMPDIR:-/tmp}/board-sh.$$" || true
CODE="$(cat "${TMPDIR:-/tmp}/board-sh.$$" 2>/dev/null)"; rm -f "${TMPDIR:-/tmp}/board-sh.$$"
case "$CODE" in
  200) ;;
  404) echo "현황판에 ${CARD}번 카드가 없습니다. 팀장에게 카드 번호를 확인하세요(전체에 남기려면 0)." >&2; exit 1;;
  *) echo "현황판($BOARD_URL)에 알리지 못했습니다. 현황판 서버가 켜져 있는지 확인하세요." >&2; exit 1;;
esac
