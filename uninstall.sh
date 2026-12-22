#!/bin/bash
# 현황판 지우기: launchd 서비스를 끄고 지우고, 팀장 프로젝트의 훅에서 이 폴더의 장치(답 옮기기 · 받은 말)만 뺀다(고치기 전 사본).
# 이 폴더(카드 · 대화 자료 포함)는 남긴다. 다 지우려면 이 대본 뒤에 폴더를 휴지통에 넣으세요.
# 묻지 않고 돌리려면 BOARD_PROJECT=<팀장 프로젝트 폴더> 를 준다(비우면 훅은 건드리지 않음).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="$(command -v /usr/bin/python3 || command -v python3)"
PORT="$("$PY" -c 'import json,sys
try: print(json.load(open(sys.argv[1])).get("port") or 7050)
except Exception: print(7050)' "$HERE/config.json")"
LABEL="local.work-board"; [ "$PORT" = "7050" ] || LABEL="local.work-board.$PORT"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || launchctl remove "$LABEL" 2>/dev/null || true
rm -f "$PLIST"
echo "현황판 서버를 끄고 자동 켜기를 지웠습니다($LABEL)."

PROJ="${BOARD_PROJECT-}"
if [ -z "${BOARD_PROJECT+x}" ]; then
  DEF="$("$PY" -c 'import json,sys
try: print(json.load(open(sys.argv[1])).get("project") or "")
except Exception: print("")' "$HERE/config.json")"
  read -r -p "훅을 뺄 팀장 프로젝트 폴더${DEF:+ [$DEF]}(건너뛰려면 -): " PROJ </dev/tty
  PROJ="${PROJ:-$DEF}"; [ "$PROJ" = "-" ] && PROJ=""
fi
if [ -n "$PROJ" ]; then
  PROJ="${PROJ/#\~/$HOME}"
  "$PY" - "$PROJ/.claude/settings.local.json" "$HERE" <<'PYEOF'
import json, os, shutil, sys, time
p, here = sys.argv[1:]
mine = tuple(os.path.join(here, f) for f in ("mirror-hook.py", "inbox-hook.py", "lead-hook.py"))
try:
    d = json.load(open(p))
except Exception:
    print("훅 설정 파일이 없어 건너뜁니다: " + p)
    sys.exit(0)
hooks = d.get("hooks") or {}
changed = False
for ev in list(hooks):
    keep = []
    for g in hooks[ev]:
        hs = [h for h in g.get("hooks", []) if not any(m in (h.get("command") or "") for m in mine)]
        changed |= len(hs) != len(g.get("hooks", []))
        if hs:
            keep.append(dict(g, hooks=hs))
    if keep:
        hooks[ev] = keep
    else:
        del hooks[ev]
if not changed:
    print("등록된 현황판 훅이 없습니다.")
    sys.exit(0)
shutil.copy2(p, p + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
if not hooks:
    d.pop("hooks", None)
tmp = p + ".tmp"
json.dump(d, open(tmp, "w"), ensure_ascii=False, indent=2)
os.replace(tmp, p)
print("현황판 훅을 뺐습니다: " + p)
PYEOF
fi
[ ! -f "$HERE/lead/setup.py" ] || "$PY" "$HERE/lead/setup.py" off "$PROJ"
