#!/bin/bash
# 현황판 설치(맥 전용). 이 폴더가 그대로 현황판이 된다: 설정을 묻고 config.json 을 쓰고, 로그인할 때마다 켜지는
# launchd 서비스로 서버를 띄우고, 팀장 프로젝트의 Claude Code 훅에 답 옮기기 장치(mirror-hook.py)와
# (plain · hook 방식이면) 받은 말 장치(inbox-hook.py)를 더한다.
# 다시 실행해도 겹치지 않는다. 묻지 않고 돌리려면 BOARD_YES=1 과 BOARD_* 값을 준다(README 참고).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CONF="$HERE/config.json"

say() { printf '%s\n' "$*"; }
die() { printf '설치를 멈췄습니다: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || die "맥에서만 설치할 수 있습니다."

# 1. 필요한 도구
PY="$(command -v /usr/bin/python3 || command -v python3 || true)"
[ -n "$PY" ] && "$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null \
  || die "python3(3.8 이상)이 없습니다. 터미널에서 xcode-select --install 을 실행한 뒤 다시 설치하세요."

cur() { "$PY" -c 'import json,sys
try: print(json.load(open(sys.argv[1])).get(sys.argv[2]) or "")
except Exception: print("")' "$CONF" "$1"; }

ask() { # ask <BOARD_변수> <질문> <기본값>
  local env="${!1:-}" def="$3" ans
  if [ -n "$env" ]; then printf '%s' "$env"; return; fi
  if [ "${BOARD_YES:-}" = "1" ]; then printf '%s' "$def"; return; fi
  read -r -p "$2${def:+ [$def]}: " ans </dev/tty
  printf '%s' "${ans:-$def}"
}

# 2. 에이전트 연결 방식
AGENTS="$(ask BOARD_AGENTS "에이전트 연결 방식: plain(Orca 없이, 팀원이 board.sh 로 알림) 또는 orca" "$(cur agents || true)")"
AGENTS="${AGENTS:-plain}"
case "$AGENTS" in plain|orca) ;; *) die "연결 방식은 plain 또는 orca 입니다: $AGENTS";; esac

ORCA="$(cur orca)"; RUN="$(cur run)"; LEAD="$(cur lead)"; DELIVER="$(cur deliver)"; TMUXT="$(cur tmux_target)"
if [ "$AGENTS" = "orca" ]; then
  ORCA="$(ask BOARD_ORCA "Orca 명령 위치" "${ORCA:-/Applications/Orca.app/Contents/Resources/bin/orca}")"
  if [ ! -x "$ORCA" ]; then
    say "주의: Orca 명령($ORCA)이 없습니다. 그 전에는 팀원 · 메일이 현황판에 안 붙습니다."
  elif [ -z "${BOARD_RUN:-}" ] && [ "${BOARD_YES:-}" != "1" ]; then
    say "최근 Orca 실행(run) 목록:"
    "$ORCA" orchestration run-list --json 2>/dev/null | "$PY" -c 'import json,sys
try:
  for r in json.load(sys.stdin)["result"]["runs"][:8]: print("  " + r["id"] + "  " + (r.get("objective") or "")[:60])
except Exception: print("  (목록을 읽지 못했습니다)")'
  fi
  RUN="$(ask BOARD_RUN "팀장이 쓰는 Orca 실행 ID(run_로 시작)" "$RUN")"
  LEAD="$(ask BOARD_LEAD "팀장 창 주소(orca_session_id:로 시작, 팀장 창에 물어보면 알려 줌)" "$LEAD")"
  [ -n "$RUN" ] || say "주의: 실행 ID 가 비었습니다. 팀원 · 메일이 현황판에 안 붙습니다."
  [ -n "$LEAD" ] || say "주의: 팀장 창 주소가 비었습니다. 현황판에서 보낸 말이 팀장 창에 가지 않습니다."
else
  DELIVER="$(ask BOARD_DELIVER "현황판 말을 팀장에게 전하는 방법: hook(팀장 Claude Code 훅이 다음 차례에 보여 줌) 또는 tmux(팀장 tmux 창에 바로 입력)" "${DELIVER:-hook}")"
  case "$DELIVER" in hook|tmux) ;; *) die "전달 방법은 hook 또는 tmux 입니다: $DELIVER";; esac
  if [ "$DELIVER" = "tmux" ]; then
    command -v tmux >/dev/null || say "주의: tmux 가 없습니다. brew install tmux 로 설치하세요. 그 전에는 말이 팀장에게 가지 않습니다."
    TMUXT="$(ask BOARD_TMUX "팀장이 도는 tmux 창 이름(tmux send-keys -t 에 주는 값)" "${TMUXT:-lead}")"
  fi
fi

# 3. 공통 설정
REPO="$(ask BOARD_REPO "Bitbucket 저장소(작업공간/저장소, 비우면 PR · 파이프라인 안 봄)" "$(cur repo)")"
NAME=""; TWG="$(cur twg)"; TWG="${BOARD_TWG:-${TWG:-$HOME/.local/bin/twg}}"; TWG="${TWG/#\~/$HOME}"
if [ -n "$REPO" ]; then
  NAME="$(ask BOARD_NAME "Bitbucket 에 보이는 내 이름(내 PR 만 보이게)" "$(cur me)")"
  BB_AUTH="$("$PY" -c 'import json,os,sys
try: print(os.path.expanduser(json.load(open(sys.argv[1])).get("bb_auth") or "~/.config/bitbucket_auth"))
except Exception: print(os.path.expanduser("~/.config/bitbucket_auth"))' "$CONF")"
  if [ -f "$BB_AUTH" ]; then
    : # with the token file: reads Bitbucket; twg is not needed
  elif [ ! -x "$TWG" ]; then
    say "주의: twg 도 Bitbucket 토큰 파일($BB_AUTH)도 없습니다. 그 전에는 PR · 파이프라인이 안 보입니다."
  elif ! "$TWG" bb pipeline query -r "$REPO" --limit 1 -o json >/dev/null 2>&1; then
    say "주의: twg 로 Bitbucket($REPO)을 읽지 못했습니다. 터미널에서 twg login 을 실행하세요."
  fi
fi
WT="$(ask BOARD_WORKTREES "팀원 git 워크트리가 있는 저장소(또는 저장소들이 있는 폴더)" "$(cur worktrees)")"
FEAT="$(ask BOARD_FEATURES "시안 · 캡처 폴더(현황판 /f/ 로 보임, 비우면 이 폴더의 features)" "$(cur features)")"
PORT="$(ask BOARD_PORT "포트" "$(cur port || true)")"; PORT="${PORT:-7050}"
case "$PORT" in ''|*[!0-9]*) die "포트는 숫자여야 합니다: $PORT";; esac

# config.json: 있던 다른 값(envs · quiet_minutes 등)은 그대로 두고 물은 값만 바꿈
"$PY" - "$CONF" "$AGENTS" "$DELIVER" "$TMUXT" "$ORCA" "$RUN" "$LEAD" "$TWG" "$REPO" "$NAME" "$WT" "$FEAT" "$PORT" <<'PYEOF'
import json, sys
p, agents, deliver, tmuxt, orca, run, lead, twg, repo, me, wt, feat, port = sys.argv[1:]
try:
    c = json.load(open(p))
except Exception:
    c = {}
c.update({"agents": agents, "deliver": deliver or "hook", "tmux_target": tmuxt or "lead", "orca": orca, "run": run,
          "lead": lead, "twg": twg, "repo": repo, "me": me, "worktrees": wt, "features": feat, "port": int(port)})
json.dump(c, open(p, "w"), ensure_ascii=False, indent=1)
PYEOF
chmod 600 "$CONF"
[ -f "$HERE/status.json" ] || cp "$HERE/status.example.json" "$HERE/status.json"
chmod +x "$HERE"/*.sh

# 4. 서버(launchd): 로그인할 때마다 켜지고, 멈추면 다시 켜짐
LABEL="local.work-board"; [ "$PORT" = "7050" ] || LABEL="local.work-board.$PORT"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || launchctl remove "$LABEL" 2>/dev/null || true
sleep 1
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  die "포트 $PORT 를 다른 프로그램이 쓰고 있습니다. BOARD_PORT 로 다른 포트를 고르세요."
fi
"$PY" - "$PLIST" "$LABEL" "$PY" "$HERE" <<'PYEOF'
import plistlib, sys, os
p, label, py, here = sys.argv[1:]
plistlib.dump({"Label": label, "ProgramArguments": [py, os.path.join(here, "server.py")], "WorkingDirectory": here,
               "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 10,
               "StandardOutPath": os.path.join(here, "server.log"), "StandardErrorPath": os.path.join(here, "server.log")}, open(p, "wb"))
PYEOF
launchctl bootstrap "gui/$(id -u)" "$PLIST"
up=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/status.json"; then up=1; break; fi
  sleep 1
done
[ -n "$up" ] || die "서버가 켜지지 않았습니다. $HERE/server.log 를 확인하세요."

# 5. 팀장 프로젝트의 .claude/settings.local.json 에 훅 더하기(있는 훅은 그대로, 고치기 전 사본)
PROJ="$(ask BOARD_PROJECT "팀장 창이 일하는 프로젝트 폴더(훅을 넣을 곳, 비우면 건너뜀)" "")"
if [ -n "$PROJ" ]; then
  PROJ="${PROJ/#\~/$HOME}"
  [ -d "$PROJ" ] || die "프로젝트 폴더가 없습니다: $PROJ"
  INBOXHOOK=""; [ "$AGENTS" = "plain" ] && [ "$DELIVER" = "hook" ] && INBOXHOOK="$HERE/inbox-hook.py"
  "$PY" - "$PROJ/.claude/settings.local.json" "$HERE/mirror-hook.py" "$INBOXHOOK" <<'PYEOF'
import json, os, shutil, sys, time
p, mirror, inbox = sys.argv[1:]
os.makedirs(os.path.dirname(p), exist_ok=True)
try:
    d = json.load(open(p))
except FileNotFoundError:
    d = {}
except Exception:
    sys.exit("설정 파일을 읽지 못했습니다(JSON 이 아님): " + p)
want = [("Stop", mirror)] + ([("Stop", inbox), ("UserPromptSubmit", inbox)] if inbox else [])
hooks = d.setdefault("hooks", {})
add = [(ev, f) for ev, f in want if not any(f in (h.get("command") or "") for g in hooks.get(ev, []) for h in g.get("hooks", []))]
if not add:
    print("훅은 이미 등록되어 있습니다.")
    sys.exit(0)
if os.path.exists(p):
    shutil.copy2(p, p + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
for ev, f in add:
    hooks.setdefault(ev, []).append({"hooks": [{"type": "command", "command": "python3 '" + f + "'", "timeout": 10}]})
tmp = p + ".tmp"
json.dump(d, open(tmp, "w"), ensure_ascii=False, indent=2)
os.replace(tmp, p)
print("훅을 등록했습니다: " + p + " (" + ", ".join(ev + " " + os.path.basename(f) for ev, f in add) + ")")
PYEOF
fi

say ""
say "현황판이 켜졌습니다: http://127.0.0.1:$PORT/"
say "팀장 창에는 $HERE/AGENTS.md 를 읽으라고 한 번 말하세요."
