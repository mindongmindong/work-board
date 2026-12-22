#!/usr/bin/env python3
"""팀장 규칙 넣기 · 빼기(install.sh · uninstall.sh 가 부름).
  setup.py on [팀장 프로젝트 폴더]    config.json 에 lead_rules · guards 를 적고, 프로젝트의 훅에 guard.py 를 더함
                                      (Claude Code 가 아닌 팀장이면 폴더 없이: 규칙 글만)
  setup.py off [팀장 프로젝트 폴더]   그것만 다시 뺌. 규칙 글 · 적어 둔 것(notes) · 단어 목록은 남김
있던 훅과 설정은 그대로 두고, 프로젝트 설정은 고치기 전에 사본을 남긴다. 다시 실행해도 겹치지 않는다."""
import json, os, re, shlex, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.dirname(HERE)
CONF = os.path.join(BOARD, "config.json")
GUARD = shlex.quote(os.path.join(HERE, "guard.py"))
WANT = [("PostToolUse", "Edit|Write|MultiEdit|Bash", "handoff", 10), ("PreToolUse", "Bash", "merge", 60),
        ("PreToolUse", "AskUserQuestion", "ask", 10), ("Stop", None, "words", 10)]


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        if not isinstance(d, dict) or not isinstance(d.get("hooks") or {}, dict):
            raise ValueError
        return d
    except FileNotFoundError:
        return {}
    except ValueError:
        sys.exit("설정 파일을 읽지 못해 아무것도 바꾸지 않았습니다. JSON 이 맞는지 확인하세요: " + path)


def write(path, d, indent):
    path = os.path.realpath(path)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=indent)
    if os.path.exists(path):
        shutil.copymode(path, tmp)
    os.replace(tmp, path)


def settings_of(proj):
    return os.path.join(os.path.expanduser(proj), ".claude", "settings.local.json")


def save_settings(path, d):
    if os.path.exists(path):
        shutil.copy2(path, path + ".bak-" + time.strftime("%Y%m%d-%H%M%S") + "-rules")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write(path, d, 2)


def drop(d, all_of_mine):
    """guard.py 훅을 뺌: 이 폴더의 것(all_of_mine 일 때)과, 현황판 폴더를 옮기거나 지워 파일이 없어진 것."""
    hooks, removed = d.get("hooks") or {}, 0

    def mine(h):
        m = re.fullmatch(r"\[ ! -f (.+) \] \|\| python3 \1 \w+", h.get("command") or "")
        path = shlex.split(m.group(1))[0] if m else ""
        return path.endswith("/lead/guard.py") and (all_of_mine and m.group(1) == GUARD or not os.path.exists(path))

    for event in list(hooks):
        groups = []
        for g in hooks[event]:
            keep = [h for h in g.get("hooks") or [] if not mine(h)]
            gone = len(g.get("hooks") or []) - len(keep)
            removed += gone
            if keep or not gone:
                groups.append(dict(g, hooks=keep) if gone else g)
        if groups:
            hooks[event] = groups
        elif removed:
            del hooks[event]
    if removed and not hooks:
        d.pop("hooks", None)
    return removed


def merge_tool(proj, conf):
    """PR 검사를 읽을 도구: GitHub 이면 gh, Bitbucket 이면 twg, 둘 다 아니거나 도구가 없으면 끔."""
    try:
        url = subprocess.run(["git", "-C", proj, "remote", "get-url", "origin"], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        url = ""
    if "github.com" in url and shutil.which("gh"):
        return "gh"
    if "bitbucket.org" in url and (shutil.which("twg") or os.path.exists(os.path.expanduser(conf.get("twg") or ""))):
        return "twg"
    return False


def on(proj):
    proj = os.path.realpath(os.path.expanduser(proj)) if proj else ""
    if proj and not os.path.isdir(proj):
        sys.exit("프로젝트 폴더가 없습니다: " + proj)
    conf, added = read(CONF), 0
    before = conf.get("lead_rules_project") or ""
    if proj:
        path = settings_of(proj)
        d = read(path)
        dropped = drop(d, False)
        hooks = d.get("hooks") or {}
        d["hooks"] = hooks
        for event, matcher, name, limit in WANT:
            cmd = f"[ ! -f {GUARD} ] || python3 {GUARD} {name}"  # python3 on a missing file ends with 2, which blocks
            if any(h.get("command") == cmd for g in hooks.get(event) or [] for h in g.get("hooks") or []):
                continue
            group = {"hooks": [{"type": "command", "command": cmd, "timeout": limit}]}
            hooks.setdefault(event, []).append(dict({"matcher": matcher}, **group) if matcher else group)
            added += 1
        if added or dropped:
            save_settings(path, d)
    if before and before != proj:
        unhook(before)
    conf["lead_rules_project"] = proj
    conf["lead_rules"] = True
    guards = conf.setdefault("guards", {})  # 있던 값은 그대로, 없는 것만 채움
    for name in ("handoff", "ask", "words"):
        guards.setdefault(name, True)
    if "merge" not in guards:
        guards["merge"] = merge_tool(proj, conf) if proj else False
    write(CONF, conf, 1)
    for folder in ("notes", "state"):
        os.makedirs(os.path.join(HERE, folder), exist_ok=True)
    mine = os.path.join(HERE, "plain-words.txt")
    if not os.path.exists(mine):
        shutil.copy2(os.path.join(HERE, "plain-words.example.txt"), mine)
    snap = os.path.join(HERE, "state", "handoff-ok.json")
    if not os.path.exists(snap):  # 이미 넘겨 둔 카드는 다시 따지지 않음
        try:
            with open(os.path.join(BOARD, "status.json"), encoding="utf-8") as f:
                items = json.load(f).get("items") or []
        except Exception:
            items = []
        write(snap, [str(i.get("no")) for i in items if i.get("state") == "user"], None)
    print(f"팀장 규칙을 넣었습니다: {HERE}/RULES.md (막는 장치 {added}개 새로 등록)")
    if guards["merge"]:
        print("합치기 전 확인이 켜졌습니다. 저장소에 자동 검사가 없으면 합치기가 늘 막히니 config.json 의 guards 에서 merge 를 false 로 바꾸세요.")
    elif proj:
        print("합치기 전 확인은 꺼져 있습니다. 켜려면 config.json 의 guards 에서 merge 를 \"gh\"(GitHub) 또는 \"twg\"(Bitbucket)로 바꾸세요.")


def unhook(proj):
    path = settings_of(proj)
    d = read(path)
    removed = drop(d, True)
    if removed:
        save_settings(path, d)
    return removed


def off(proj):
    conf = read(CONF)
    places = {os.path.realpath(os.path.expanduser(p)) for p in (proj, conf.get("lead_rules_project")) if p}
    removed = sum(unhook(p) for p in places)
    if conf.get("lead_rules") is not False or conf.get("lead_rules_project"):
        conf["lead_rules"] = False
        conf.pop("lead_rules_project", None)
        write(CONF, conf, 1)
    print(f"팀장 규칙은 쓰지 않습니다(막는 장치 {removed}개 뺌).")


if __name__ == "__main__":
    if len(sys.argv) in (2, 3) and sys.argv[1] in ("on", "off"):
        {"on": on, "off": off}[sys.argv[1]](sys.argv[2] if len(sys.argv) == 3 else "")
    else:
        sys.exit("쓰는 법: setup.py on|off [팀장 프로젝트 폴더]")
