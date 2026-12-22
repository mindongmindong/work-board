#!/bin/bash
# 현황판 설치(맥 전용). 이 폴더가 그대로 현황판이 된다: 값을 찾아 config.json 을 쓰고, 로그인할 때마다 켜지는
# launchd 서비스로 서버를 띄우고, 팀장 프로젝트의 Claude Code 훅을 더한 뒤, 이어졌는지 점검한다(board.sh doctor).
# 다시 실행하면 점검에서 안 된 것만 다시 묻는다. 처음부터 다 물으려면 --all.
# 묻지 않고 돌리려면 BOARD_YES=1 과 BOARD_* 값을 준다(README 참고).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd -P)"
CONF="$HERE/config.json"

say() { printf '%s\n' "$*"; }
note() { printf '%s\n' "$*" >&2; }
die() { printf '설치를 멈췄습니다: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || die "맥에서만 됩니다. 서버를 저절로 켜는 데 맥의 launchd 를 쓰기 때문입니다."
case "$HERE/" in
  "$HOME/Desktop/"*|"$HOME/Documents/"*|"$HOME/Downloads/"*|"$HOME/Library/Mobile Documents/"*)
    die "맥은 저절로 켜지는 프로그램이 데스크탑 · 문서 · 다운로드 · iCloud 폴더를 읽지 못하게 막습니다. 이 두 줄로 옮긴 뒤 설치하세요.
  mv '$HERE' ~/work-board
  bash ~/work-board/install.sh";;
esac

# 1. 필요한 도구
PY="$(command -v /usr/bin/python3 || command -v python3 || true)"
[ -n "$PY" ] && "$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null \
  || die "python3(3.8 이상)이 없습니다. 터미널에서 xcode-select --install 을 실행한 뒤 다시 설치하세요."

cur() { "$PY" -c 'import json,sys
try: print(json.load(open(sys.argv[1])).get(sys.argv[2]) or "")
except Exception: print("")' "$CONF" "$1"; }
find_() { "$PY" "$HERE/connect.py" find "$@" 2>/dev/null || true; }

# 다시 실행: 점검에서 안 된 것(BAD)만 다시 묻는다
AGAIN=""; BAD=""
if [ -f "$CONF" ] && [ "${1:-}" != "--all" ]; then
  AGAIN=1
  BAD=" $("$PY" "$HERE/connect.py" bad) "
  case "$BAD" in *" config "*) die "config.json 이 올바른 JSON 이 아닙니다. 쉼표 · 괄호를 고치거나 파일을 지우고 다시 실행하세요.";; esac
  say "이미 설치된 현황판입니다. 이어지지 않은 것만 다시 묻습니다(다 다시 정하려면 install.sh --all)."
fi
# plain 으로 깔려 있는데 Orca 가 있으면: 현황판에 쓴 말이 Orca 창에 안 보이는 까닭이라 바꿀지 묻는다(점검은 plain 으로는 다 「됨」)
if [ -n "$AGAIN" ] && [ "$(cur agents)" != "orca" ] && [ -z "${BOARD_AGENTS:-}" ] && [ "${BOARD_YES:-}" != "1" ]; then
  O="${BOARD_ORCA:-$(cur orca)}"; O="${O:-/Applications/Orca.app/Contents/Resources/bin/orca}"
  if [ -x "$O" ] || command -v orca >/dev/null; then
    say "지금은 Orca 없이 쓰는 방식(plain)입니다. 현황판에 쓴 말이 Orca 의 팀장 창에 바로 보이지 않습니다."
    read -r -p "Orca 로 잇는 방식으로 바꿀까요? (예/아니요) [예]: " ANS </dev/tty
    case "${ANS:-예}" in 예|네|y|Y|yes) AGAIN=""; BOARD_AGENTS=orca;; esac
  fi
fi
need() { [ -z "$AGAIN" ] && return 0; local k; for k in $1; do case "$BAD" in *" $k "*) return 0;; esac; done; return 1; }

ask() { # ask <점검 이름들> <BOARD_변수> <질문> <기본값>
  local env="${!2:-}" def="$4" ans
  if [ -n "$env" ]; then printf '%s' "$env"; return; fi
  if [ "${BOARD_YES:-}" = "1" ] || ! need "$1"; then printf '%s' "$def"; return; fi
  read -r -p "$3${def:+ [$def]}: " ans </dev/tty
  printf '%s' "${ans:-$def}"
}

pick() { # pick <점검 이름들> <BOARD_변수> <질문> <지금 값> <못 고를 때 할 일>; 후보는 표준 입력에 「값<탭>설명」 한 줄씩
  # 기본값: 지금 값이 후보에 있으면 그 값, 아니면 하나뿐인 후보. 여럿이면 기본값 없이 고르게 한다
  local env="${!2:-}" now="$4" def="" n=0 v l ans vals labs i
  vals=(); labs=()
  while IFS=$'\t' read -r v l; do
    [ -n "$v" ] || continue
    vals[$n]="$v"; labs[$n]="$l"; n=$((n + 1)); [ "$v" = "$now" ] && def="$n"
  done
  if [ -n "$env" ]; then printf '%s' "$env"; return; fi
  if ! need "$1"; then printf '%s' "$now"; return; fi
  [ -z "$def" ] && [ "$n" = 1 ] && def=1
  if [ "${BOARD_YES:-}" = "1" ]; then [ -n "$def" ] && printf '%s' "${vals[$((def - 1))]}" || printf '%s' "$now"; return; fi
  note ""; note "$3"
  i=0; while [ "$i" -lt "$n" ]; do note "  $((i + 1))) ${labs[$i]}"; i=$((i + 1)); done
  [ "$n" = 0 ] && note "  (저절로 찾은 것이 없습니다)"
  note "  $5"
  while :; do
    read -r -p "번호 또는 값${def:+ [$def]}: " ans </dev/tty
    ans="${ans:-$def}"
    case "$ans" in
      *[!0-9]*|'') printf '%s' "$ans"; return;;
      *) if [ "$ans" -ge 1 ] && [ "$ans" -le "$n" ]; then printf '%s' "${vals[$((ans - 1))]}"; return; fi
         note "1부터 $n 사이의 번호를 넣으세요.";;
    esac
  done
}

# 2. 에이전트 연결 방식. 이미 정한 방식은 --all 이나 BOARD_AGENTS 로만 바꾼다
ORCA="${BOARD_ORCA:-$(cur orca)}"; ORCA="${ORCA:-/Applications/Orca.app/Contents/Resources/bin/orca}"
[ -x "$ORCA" ] || ORCA="$(command -v orca || printf '%s' "$ORCA")"
AGENTS="$(cur agents)"
if [ -z "$AGENTS" ]; then AGENTS=plain; [ "${BOARD_YES:-}" != "1" ] && [ -x "$ORCA" ] && AGENTS=orca; fi
[ -n "$AGAIN" ] && [ -n "$(cur agents)" ] && BOARD_AGENTS="${BOARD_AGENTS:-$AGENTS}"
AGENTS="$(ask "hook lead workers" BOARD_AGENTS "에이전트 연결 방식: orca(Orca 앱으로 팀원을 띄움) 또는 plain(그 밖에. 팀원이 board.sh 로 알림)" "$AGENTS")"
case "$AGENTS" in plain|orca) ;; *) die "연결 방식은 plain 또는 orca 입니다: $AGENTS";; esac
export BOARD_ORCA="$ORCA"
if [ "$AGENTS" = "orca" ]; then
  [ -x "$ORCA" ] || die "Orca 명령($ORCA)이 없습니다. Orca 앱을 설치하고 한 번 연 뒤 다시 실행하세요. 다른 곳에 있으면 BOARD_ORCA=<위치> 를 앞에 붙이세요."
  "$ORCA" status --json 2>/dev/null | grep -q '"reachable": *true' || die "Orca 앱이 꺼져 있습니다. Orca 를 켠 뒤 다시 실행하세요. 켜져 있어야 팀장 창을 저절로 찾습니다."
fi

# 3. 팀장 프로젝트: 나머지 값(팀장 창 · 팀원 폴더 · 대화 기록 자리 · 저장소)을 여기서 찾는다
PROJ="$(cur project)"; PROJ="${PROJ:-$(find_ project)}"
now_first() { # 지금 값을 후보 맨 앞에(후보 목록에 없어도 Enter 로 그대로 쓰게)
  local v="$1" l; [ -n "$v" ] && printf '%s\t%s (지금 값)\n' "$v" "$v"
  while IFS= read -r l; do [ -n "$l" ] && [ "${l%%$'\t'*}" != "$v" ] && printf '%s\n' "$l"; done; return 0
}
while :; do
  if [ "$AGENTS" = "orca" ]; then
    PROJ="$(find_ projects | now_first "$PROJ" | pick "hook" BOARD_PROJECT "팀장이 일하는 프로젝트 폴더는 어디인가요?" "$PROJ" "목록에 없으면 폴더 경로를 넣으세요(Finder 에서 폴더를 이 창에 끌어 놓으면 경로가 들어갑니다).")"
  else
    PROJ="$(ask "hook" BOARD_PROJECT "팀장이 일하는 프로젝트 폴더(Finder 에서 이 창에 끌어 놓으면 경로가 들어감. Claude Code 가 아닌 팀장이면 -)" "$PROJ")"
  fi
  PROJ="${PROJ%"${PROJ##*[![:space:]]}"}"; PROJ="$(printf '%s' "$PROJ" | sed 's/\\\(.\)/\1/g')"; PROJ="${PROJ/#\~/$HOME}"
  [ "$PROJ" = "-" ] && PROJ=""
  if [ -z "$PROJ" ] || [ -d "$PROJ" ]; then break; fi
  if [ -n "${BOARD_PROJECT:-}" ] || [ "${BOARD_YES:-}" = "1" ] || ! need hook; then die "프로젝트 폴더가 없습니다: $PROJ"; fi
  note "그런 폴더가 없습니다: $PROJ"; PROJ=""
done

RUN="$(cur run)"; LEAD="$(cat "$HERE/lead.txt" 2>/dev/null || true)"; LEAD="${LEAD:-$(cur lead)}"
DELIVER="$(cur deliver)"; TMUXT="$(cur tmux_target)"
if [ "$AGENTS" = "orca" ]; then
  LEAD="$(find_ leads "$PROJ" | pick "lead" BOARD_LEAD "어느 창이 팀장인가요? (팀원 창은 빼고 보여 줍니다)" "$LEAD" "아직 안 열었으면 그냥 Enter. 그 폴더에서 팀장 창을 열고 말을 걸면 저절로 적힙니다.")"
  case "$LEAD" in ''|orca_session_id:*|term_*) ;; *) LEAD="orca_session_id:$LEAD";; esac
  RUN="$(find_ runs | pick "workers" BOARD_RUN "팀장이 쓰는 Orca 실행(팀원을 묶는 단위)은 어느 것인가요?" "$RUN" "모르면 그냥 Enter. 팀장 창에 말을 걸면 저절로 적힙니다.")"
else
  [ -n "$AGAIN" ] && [ -n "$DELIVER" ] && BOARD_DELIVER="${BOARD_DELIVER:-$DELIVER}"
  DELIVER="$(ask "lead" BOARD_DELIVER "현황판 말을 팀장에게 전하는 방법: hook(팀장 Claude Code 가 다음 차례에 봄) 또는 tmux(팀장 tmux 창에 바로 입력)" "${DELIVER:-hook}")"
  case "$DELIVER" in hook|tmux) ;; *) die "전달 방법은 hook 또는 tmux 입니다: $DELIVER";; esac
  if [ "$DELIVER" = "tmux" ]; then
    TMUXT="$(ask "lead" BOARD_TMUX "팀장이 도는 tmux 창 이름(그 창에서 tmux display-message -p '#S' 로 보임)" "${TMUXT:-lead}")"
  fi
fi

# 4. 저절로 찾는 값. 찾았으면 묻지 않는다
TWG="${BOARD_TWG:-$(cur twg)}"; TWG="${TWG:-$HOME/.local/bin/twg}"; TWG="${TWG/#\~/$HOME}"
[ -x "$TWG" ] || TWG="$(command -v twg || printf '%s' "$TWG")"
export BOARD_TWG="$TWG"
BB_AUTH="$(cur bb_auth)"; BB_AUTH="${BB_AUTH:-$HOME/.config/bitbucket_auth}"; BB_AUTH="${BB_AUTH/#\~/$HOME}"
REPO="$(cur repo)"
if [ -z "$REPO" ] && [ -z "$AGAIN" ] && [ -n "$PROJ" ] && { [ -f "$BB_AUTH" ] || [ -x "$TWG" ]; }; then REPO="$(find_ repo "$PROJ")"; fi
REPO="$(ask "bitbucket" BOARD_REPO "PR 을 볼 Bitbucket 저장소(작업공간/저장소, 안 보려면 -)" "$REPO")"
[ "$REPO" = "-" ] && REPO=""
NAME="$(cur me)"
if [ -n "$REPO" ]; then
  cands=""
  if [ -z "${BOARD_NAME:-}" ] && need bitbucket && [ "${BOARD_YES:-}" != "1" ]; then cands="$(find_ names "$REPO")"; fi
  NAME="$(printf '%s\n' "$cands" | now_first "$NAME" | pick "bitbucket" BOARD_NAME "Bitbucket 에서 내 이름은 무엇인가요? (내 PR 만 보이게)" "$NAME" "목록에 없으면 Bitbucket 오른쪽 위 내 사진을 눌러 보이는 이름을 그대로 넣으세요.")"
fi
WT="${BOARD_WORKTREES:-$(cur worktrees)}"
if [ -z "${BOARD_WORKTREES:-}" ] && [ -n "$PROJ" ] && { [ -z "$WT" ] || need folders; }; then
  FOUND="$(find_ worktrees "$PROJ" "$AGENTS")"; WT="${FOUND:-$WT}"
fi
[ -n "$WT" ] && [ -d "${WT/#\~/$HOME}" ] || WT="$(ask "folders" BOARD_WORKTREES "팀원 작업 폴더(git 워크트리)가 있는 저장소나 그 위 폴더(없으면 Enter)" "")"
FEAT="${BOARD_FEATURES:-$(cur features)}"
LOGS="${BOARD_LEAD_LOG:-$(cur lead_log)}"
if [ -z "${BOARD_LEAD_LOG:-}" ] && [ -n "$PROJ" ] && { [ -z "$LOGS" ] || need lead_log; }; then LOGS="$(find_ lead_log "$PROJ")"; fi

# 5. 포트: 다른 프로그램이나 다른 폴더의 현황판이 쓰면 다음 빈 포트를 권한다
label() { [ "$1" = "7050" ] && printf 'local.work-board' || printf 'local.work-board.%s' "$1"; }
taken() { # 이 포트를 남이 쓰는가(이 폴더의 서버가 쓰는 것은 남이 아님)
  local at; at="$(/usr/libexec/PlistBuddy -c 'Print :WorkingDirectory' "$HOME/Library/LaunchAgents/$(label "$1").plist" 2>/dev/null || true)"
  if [ -n "$at" ]; then [ "$at" != "$HERE" ] && [ -d "$at" ]; return; fi  # 없는 폴더의 서비스: 이 폴더가 거기서 옮겨 온 것
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}
OLDPORT="$(cur port)"; PORT="${BOARD_PORT:-${OLDPORT:-7050}}"
case "$PORT" in ''|*[!0-9]*) die "포트는 숫자여야 합니다: $PORT";; esac
# 이 폴더의 서버가 다른 이름의 서비스로 이미 켜져 있으면(예전에 손으로 만든 서비스) 그대로 둔다
KEEP=""
if [ "$PORT" = "$OLDPORT" ] && [ ! -f "$HOME/Library/LaunchAgents/$(label "$PORT").plist" ] && "$PY" "$HERE/connect.py" up; then KEEP=1; fi
if [ -z "$KEEP" ] && taken "$PORT"; then
  [ -z "${BOARD_PORT:-}" ] && [ "${BOARD_YES:-}" != "1" ] || die "포트 $PORT 를 다른 프로그램이나 다른 폴더의 현황판이 쓰고 있습니다. BOARD_PORT 로 다른 포트를 고르세요."
  FREE=$((PORT + 1)); while taken "$FREE"; do FREE=$((FREE + 1)); done
  read -r -p "포트 $PORT 는 다른 프로그램이 씁니다. 대신 쓸 포트 [$FREE]: " PORT </dev/tty; PORT="${PORT:-$FREE}"
  case "$PORT" in *[!0-9]*) die "포트는 숫자여야 합니다: $PORT";; esac
  taken "$PORT" && die "포트 $PORT 도 쓰이고 있습니다. 다시 실행해 다른 포트를 고르세요."
fi

say ""
say "이렇게 설치합니다."
say "  연결 방식       $AGENTS"
say "  팀장 프로젝트   ${PROJ:-(없음)}"
if [ "$AGENTS" = "orca" ]; then
  LEADW="(아직 없음)"; [ -n "$LEAD" ] && LEADW="…${LEAD:$((${#LEAD} - 4))}"
  say "  팀장 창         $LEADW"
fi
say "  팀원 폴더       ${WT:-(안 봄)}"
say "  Bitbucket       ${REPO:-(안 봄)}"
say "  주소            http://127.0.0.1:$PORT/"

# config.json: 있던 다른 값(envs · quiet_minutes 등)은 그대로 두고 여기서 정한 값만 바꿈
"$PY" - "$CONF" "$AGENTS" "$DELIVER" "$TMUXT" "$ORCA" "$RUN" "$LEAD" "$TWG" "$REPO" "$NAME" "$WT" "$FEAT" "$PORT" "$PROJ" "$LOGS" <<'PYEOF'
import json, os, sys
p, agents, deliver, tmuxt, orca, run, lead, twg, repo, me, wt, feat, port, proj, logs = sys.argv[1:]
try:
    c = json.load(open(p))
except Exception:
    c = {}
c.update({"agents": agents, "deliver": deliver or "hook", "tmux_target": tmuxt or "lead", "orca": orca, "run": run,
          "lead": lead, "twg": twg, "repo": repo, "me": me, "worktrees": wt, "features": feat, "port": int(port),
          "project": proj, "lead_log": logs})
with open(p + ".tmp", "w") as f:
    json.dump(c, f, ensure_ascii=False, indent=1)
os.chmod(p + ".tmp", 0o600)
os.replace(p + ".tmp", p)
PYEOF
# lead.txt beats config.json, so an address chosen here goes there too
if [ "$AGENTS" = "orca" ] && [ -n "$LEAD" ]; then printf '%s\n' "$LEAD" > "$HERE/lead.txt"; fi
[ -f "$HERE/status.json" ] || cp "$HERE/status.example.json" "$HERE/status.json"
chmod +x "$HERE"/*.sh

# 6. 팀장 프로젝트의 .claude/settings.local.json 에 훅 더하기(있는 훅은 그대로, 고치기 전 사본)
if [ -n "$PROJ" ]; then
  INBOXHOOK=""; [ "$AGENTS" = "plain" ] && [ "$DELIVER" = "hook" ] && INBOXHOOK="$HERE/inbox-hook.py"
  "$PY" - "$PROJ/.claude/settings.local.json" "$HERE" "$INBOXHOOK" <<'PYEOF'
import json, os, re, shutil, sys, time
p, here, inbox = sys.argv[1:]
os.makedirs(os.path.dirname(p), exist_ok=True)
try:
    d = json.load(open(p))
except FileNotFoundError:
    d = {}
except Exception:
    sys.exit("설정 파일을 읽지 못했습니다(JSON 이 아님): " + p)
mirror, lead = os.path.join(here, "mirror-hook.py"), os.path.join(here, "lead-hook.py")
want = [("Stop", mirror), ("SessionStart", lead), ("UserPromptSubmit", lead)] + ([("Stop", inbox), ("UserPromptSubmit", inbox)] if inbox else [])
hooks = d.setdefault("hooks", {})


def gone(h):  # this board's hook at a place the folder was moved away from
    m = re.fullmatch(r"python3 '(.+/(?:mirror|inbox|lead)-hook\.py)'", h.get("command") or "")
    return bool(m) and not os.path.exists(m.group(1))


dropped = 0
for ev in list(hooks):
    keep = []
    for g in hooks[ev]:
        hs = [h for h in g.get("hooks", []) if not gone(h)]
        dropped += len(g.get("hooks", [])) - len(hs)
        if hs or not g.get("hooks"):
            keep.append(dict(g, hooks=hs) if "hooks" in g else g)
    hooks[ev] = keep
add = [(ev, f) for ev, f in want if not any(f in (h.get("command") or "") for g in hooks.get(ev, []) for h in g.get("hooks", []))]
if not add and not dropped:
    print("훅은 이미 등록되어 있습니다.")
    sys.exit(0)
if os.path.exists(p):
    shutil.copy2(p, p + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
for ev, f in add:
    hooks.setdefault(ev, []).append({"hooks": [{"type": "command", "command": "python3 '" + f + "'", "timeout": 10}]})
for ev in [e for e in hooks if not hooks[e]]:
    del hooks[ev]
tmp = p + ".tmp"
with open(tmp, "w") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
os.replace(tmp, p)
print("팀장 프로젝트에 훅을 등록했습니다: " + p)
PYEOF
fi

# 팀장 규칙(lead/): 처음 한 번 묻고, 다시 실행할 때는 전에 고른 대로. 묻지 않고 돌리면(BOARD_YES=1) BOARD_RULES=예 일 때만 새로 넣음
RULES="${BOARD_RULES:-}"; HAD="$(cur lead_rules)"; ASKED=""
grep -q '"lead_rules"' "$CONF" && ASKED=1
if [ -z "$RULES" ] && [ "${BOARD_YES:-}" != "1" ] && { [ -z "$AGAIN" ] || [ -z "$ASKED" ]; }; then
  RDEF="예"; [ -n "$ASKED" ] && [ -z "$HAD" ] && RDEF="아니요"
  say "팀장 규칙: 일하는 순서를 적은 글과, 점검 · 확인을 빠뜨리면 팀장을 멈춰 세우는 장치 4개입니다. 나중에 뺄 수 있습니다($HERE/lead)."
  read -r -p "팀장 규칙도 넣을까요? (예/아니요) [$RDEF]: " RULES </dev/tty
  RULES="${RULES:-$RDEF}"
elif [ -z "$RULES" ] && [ -n "$HAD" ]; then
  RULES="예"  # 이미 넣은 컴퓨터: 폴더나 프로젝트가 바뀌었으면 훅을 맞춤
fi
case "$RULES" in
  예|네|y|Y|yes) "$PY" "$HERE/lead/setup.py" on "$PROJ" || say "주의: 팀장 규칙을 넣지 못했습니다. 현황판은 그대로 쓸 수 있습니다.";;
  "") ;;
  *) "$PY" "$HERE/lead/setup.py" off "$PROJ" || say "주의: 팀장 규칙을 빼지 못했습니다.";;
esac

# 7. 서버(launchd): 로그인할 때마다 켜지고, 멈추면 다시 켜짐
if [ -n "$KEEP" ]; then
  say "서버는 다른 이름의 맥 서비스로 이미 켜져 있어 그대로 둡니다."
else
LABEL="$(label "$PORT")"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents"
stop() { launchctl bootout "gui/$(id -u)/$1" 2>/dev/null || launchctl remove "$1" 2>/dev/null || true; }
if [ -n "$OLDPORT" ] && [ "$OLDPORT" != "$PORT" ]; then  # 포트를 바꿈: 이 폴더의 옛 서비스는 끈다
  OLD="$HOME/Library/LaunchAgents/$(label "$OLDPORT").plist"
  if [ "$(/usr/libexec/PlistBuddy -c 'Print :WorkingDirectory' "$OLD" 2>/dev/null || true)" = "$HERE" ]; then stop "$(label "$OLDPORT")"; rm -f "$OLD"; fi
fi
stop "$LABEL"
for _ in 1 2 3 4 5 6; do lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  die "포트 $PORT 를 다른 프로그램이 쓰고 있습니다. BOARD_PORT 로 다른 포트를 고르세요."
fi
"$PY" - "$PLIST" "$LABEL" "$PY" "$HERE" <<'PYEOF'
import plistlib, sys, os
p, label, py, here = sys.argv[1:]
with open(p, "wb") as f:
    plistlib.dump({"Label": label, "ProgramArguments": [py, os.path.join(here, "server.py")], "WorkingDirectory": here,
                   "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 10,
                   "StandardOutPath": os.path.join(here, "server.log"), "StandardErrorPath": os.path.join(here, "server.log")}, f)
PYEOF
launchctl bootstrap "gui/$(id -u)" "$PLIST" || note "서버를 맥에 등록하지 못했습니다."
for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/status.json" && break
  sleep 1
done
fi

# 8. 점검: 안 된 것이 있으면 성공처럼 끝내지 않는다
say ""
say "점검"
RC=0; REPORT="$("$PY" "$HERE/connect.py" doctor)" || RC=$?
printf '%s\n' "$REPORT" | sed '$d'
LAST="$(printf '%s\n' "$REPORT" | tail -1)"

if [ -z "$(printf '%s\n' "$REPORT" | grep '^안 됨  \(서버\|팀장에게\)')" ] && { [ "${BOARD_TEST:-}" = "1" ] || [ "${BOARD_YES:-}" != "1" ]; }; then
  ANS="예"; [ "${BOARD_TEST:-}" = "1" ] || read -r -p "팀장에게 시험 말을 하나 보내 볼까요? (예 / Enter 는 아니요): " ANS </dev/tty
  case "$ANS" in
    예|네|y|Y|yes)
      CODE="$(printf '{"no":0,"to":"lead","text":"현황판 설치 시험입니다. 「받았습니다」라고만 답해 주세요."}' | curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$PORT/say" || true)"
      if [ "$CODE" = "204" ]; then
        say "보냈습니다. 팀장의 답이 현황판 대화 「전체」에 보이면 다 이어진 것입니다."
        [ "$AGENTS" = "plain" ] && [ "$DELIVER" = "hook" ] && say "팀장이 쉬는 중이면 팀장 창에 아무 말이나 한 번 넣어야 봅니다."
      else
        RC=1; LAST="아직 연결 안 됨: 팀장에게 말 보내기(시험 말이 안 갔습니다)"
      fi;;
  esac
fi

say ""
say "현황판 주소: http://127.0.0.1:$PORT/"
if [ -n "$PROJ" ]; then
  say "팀장 창이 이미 열려 있으면 그 창에 한 번만 말하세요: 「$HERE/AGENTS.md 를 읽고 그대로 현황판을 관리해 줘」"
  say "새로 여는 팀장 창은 저절로 읽습니다."
fi
case "$LAST" in
  "아직 연결 안 됨"*)
    say ""
    say "켜졌지만 $LAST"
    say "위 → 줄대로 고친 뒤 다시 점검하세요: $HERE/board.sh doctor";;
  *) say "$LAST";;
esac
exit "$RC"
