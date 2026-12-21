#!/bin/bash
# 팀장 → 사용자 answer on a board card's feed (0 = 전체): reply.sh <번호> "<답>"
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("port") or 7050)' "$HERE/config.json" 2>/dev/null || echo 7050)"
python3 -c 'import json,sys;print(json.dumps({"no":int(sys.argv[1]),"text":sys.argv[2]}))' "$1" "$2" | curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$PORT/reply"
