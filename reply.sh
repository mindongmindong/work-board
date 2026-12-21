#!/bin/bash
# Answer on a board card's feed (0 = 전체): reply.sh <번호> "<답>"
# The card's worker answers its card room as itself: reply.sh <번호> "<답>" --as "<팀원 이름>"
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("port") or 7050)' "$HERE/config.json" 2>/dev/null || echo 7050)"
AS=""
[ "$3" = "--as" ] && AS="$4"
python3 -c 'import json,sys;print(json.dumps({"no":int(sys.argv[1]),"text":sys.argv[2],"as":sys.argv[3]}))' "$1" "$2" "$AS" | curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$PORT/reply"
