#!/usr/bin/env python3
"""Claude Code hooks for the lead's project (RULES.md section 10). setup.py registers them:
  guard.py handoff  PostToolUse Edit|Write|MultiEdit|Bash   a card moved to "user" needs "check" or "nocheck"
  guard.py merge    PreToolUse Bash                         no merge before the PR's checks have passed
  guard.py ask      PreToolUse AskUserQuestion              only questions that are the person's to decide
  guard.py words    Stop                                    the answer just sent is in plain words
Silent unless ../config.json has "lead_rules": true and the guard is on in "guards". A bug or a missing file never
blocks; only `merge`, once switched on, blocks when it cannot read the checks."""
import json, os, re, shlex, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.dirname(HERE)
KINDS = ("제품 규칙", "개인 정보", "권한", "배포", "뒤집기", "사용자만 앎", "범위")
# a line that is only the heading 「정할 것」: the same expression as the board's md.js ASKH
ASKH = re.compile(r"^[ \t>]*(?:#{1,6}[ \t]+)?(?:\*\*)?[ \t]*(?:(?:아침에|오늘|지금|내일|먼저)[ \t]+)?정할 것(?:[ \t]*\d+[ \t]*(?:개|건|가지)?)?[ \t]*[:：]?(?:\*\*)?[ \t]*(?:\([^()\n]*\))?[ \t]*[:：]?(?:\*\*)?[ \t]*[:：]?[ \t]*\r?$", re.M)
# the next part of an answer ends the questions: a heading, or a line that is only bold words (md.js NEXTH, server.py)
NEXTH = re.compile(r"^(?:[ \t]{0,3}#{1,6}[ \t]+\S|\*\*(?!추천|근거)[^*\n]+\*\*[ \t]*[:：]?[ \t]*\r?$)", re.M)


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def out(o):
    print(json.dumps(o, ensure_ascii=False))


def entries(path):
    try:
        with open(path, encoding="utf-8", errors="ignore") as f:
            for line in f:
                try:
                    e = json.loads(line)
                except Exception:
                    continue
                if isinstance(e, dict) and not e.get("isMeta") and not e.get("isCompactSummary"):
                    yield e
    except (OSError, TypeError):
        return


def words_of(e):
    """The text of one transcript entry; "" for a tool result."""
    c = (e.get("message") or {}).get("content")
    if isinstance(c, str):
        return c
    c = [b for b in c or [] if isinstance(b, dict)]
    if any(b.get("type") == "tool_result" for b in c):
        return ""
    return "\n".join(b.get("text", "") for b in c if b.get("type") == "text")


def not_lead(d, conf):
    """Other windows in the lead's folder have the same hooks: a script's `claude -p`, an Orca worker, and in orca mode
    any window but the recorded lead's."""
    if conf.get("agents") == "orca":
        try:
            with open(os.path.join(BOARD, "lead.txt"), encoding="utf-8") as f:
                lead = f.read().strip()
        except OSError:
            lead = ""
        lead, me = (lead or conf.get("lead") or "").split(":")[-1], os.environ.get("ORCA_AGENT_SESSION_ID")
        if lead and me:
            return lead != me
    if os.environ.get("CLAUDE_CODE_ENTRYPOINT", "").startswith("sdk") or os.environ.get("ORCA_TERMINAL_HANDLE", "").startswith("structworker_"):
        return True
    for e in entries(d.get("transcript_path")):
        if e.get("type") == "user" and words_of(e).strip():
            return "You are a dispatched worker" in words_of(e)
    return False


# --- handoff

def handoff(d, conf, _):
    if "status.json" not in json.dumps(d.get("tool_input") or {}, ensure_ascii=False):
        return
    items = load(os.path.join(BOARD, "status.json"), {}).get("items") or []
    snap = os.path.join(HERE, "state", "handoff-ok.json")  # cards in "user" that need no more asking; setup.py makes the first one
    old = load(snap, None)
    features = os.path.expanduser(conf.get("features") or os.path.join(BOARD, "features"))
    moved = {}  # cards the person dragged on the board: the last move wins
    try:
        with open(os.path.join(BOARD, "moves.log"), encoding="utf-8") as f:
            for no, to in re.findall(r"사용자 옮김 (-?\d+) .*→ (\w+)$", f.read(), flags=re.M):
                moved[no] = to
    except OSError:
        pass

    def proven(it):
        if str(it.get("nocheck") or "").strip():
            return True
        p = str(it.get("check") or "").strip()
        p = os.path.join(features, p[3:]) if p.startswith("/f/") else os.path.expanduser(p)
        return os.path.isfile(p) and os.path.getsize(p) > 0

    ok, bad = [], []
    for it in items:
        no = str(it.get("no"))
        if it.get("state") != "user":
            continue
        if old is None or no in old or moved.get(no) == "user" or proven(it):
            ok.append(no)
        else:
            bad.append(f"{no}번 「{str(it.get('title') or '')[:30]}」")
    os.makedirs(os.path.dirname(snap), exist_ok=True)
    with open(snap, "w") as f:
        json.dump(ok, f)
    if bad:
        out({"decision": "block", "reason": "넘기기 전 점검: 사용자에게 넘긴 카드에 점검 결과가 없습니다: " + ", ".join(bad) +
             f'. {HERE}/CHECKLIST.md 로 점검한 결과 파일을 "check" 에 적으세요(전체 경로 또는 /f/…). 화면을 넘기는 카드가 아니면 '
             '"nocheck" 에 까닭을 적으세요. 아직 점검 전이면 state 를 run 으로 되돌리세요.'})


# --- merge

LEADING = {"if", "then", "else", "do", "while", "until", "!", "{", "time", "env", "exec", "command", "nohup"}


def segments(cmd):
    """The simple commands of a shell line as word lists. Heredoc bodies are dropped and quoted text stays one word,
    so a merge command that is only written about does not count."""
    cmd = re.sub(r"<<-?\s*(['\"]?)(\w+)\1([^\n]*)\n.*?^\s*\2\s*$", r"\3", cmd, flags=re.S | re.M)
    cmd = re.sub(r"\d?>&\d", " ", cmd.replace("\\\n", " ")).replace("&>", ">").replace("\n", " ; ")
    lex = shlex.shlex(cmd, posix=True, punctuation_chars=";&|()")
    lex.whitespace_split = True
    lex.commenters = ""
    try:
        words = list(lex)
    except ValueError:  # a quote left open, e.g. in a comment
        words = re.sub(r"([;&|()]+)", r" \1 ", cmd).split()
    seg = []
    for w in words + [";"]:
        if w and set(w) <= set(";&|()"):
            yield seg
            seg = []
        else:
            seg.append(w)


def take_repo(words, short):
    """(words without --repo or its short form and the value, that value)"""
    rest, repo, i = [], "", 0
    while i < len(words):
        w = words[i]
        if w in (short, "--repo"):
            repo = words[i + 1] if i + 1 < len(words) else ""
            i += 1
        elif w.startswith("--repo="):
            repo = w[7:]
        else:
            rest.append(w)
        i += 1
    return rest, repo


def first_word(words, with_value=()):
    skip = False
    for w in words:
        if skip:
            skip = False
        elif w.startswith("-") or re.match(r"\d?>", w):
            skip = w in with_value or bool(re.match(r"\d?>>?$", w))
        else:
            return w
    return ""


def run(args, cwd):
    p = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=45)
    if "{" not in p.stdout:
        raise RuntimeError((p.stderr or p.stdout).strip().split("\n")[0][:120])
    return json.JSONDecoder().raw_decode(p.stdout[p.stdout.index("{"):])[0]


def gh_checks(w, cwd, conf):
    """GitHub: [(check name, passed)] of `gh pr merge …`; None when the words are no merge."""
    w, repo = take_repo(w, "-R")  # -r is --rebase here
    if w[1:3] != ["pr", "merge"] or os.path.basename(w[0]) != "gh" or "--disable-auto" in w or "--help" in w:
        return None
    pr = first_word(w[3:], ("-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email", "--match-head-commit"))
    o = run(["gh", "pr", "view"] + ([pr] if pr else []) + (["-R", repo] if repo else []) + ["--json", "statusCheckRollup"], cwd)
    last = {}  # a check that ran again is listed twice: only its latest run counts
    for c in sorted(o.get("statusCheckRollup") or [], key=lambda c: c.get("startedAt") or ""):
        name = c.get("name") or c.get("context") or "?"
        last[(c.get("workflowName"), name)] = (name, (c.get("conclusion") or c.get("state") or "") in ("SUCCESS", "NEUTRAL", "SKIPPED"))
    return list(last.values())


def twg_checks(w, cwd, conf):
    """Bitbucket: the same for `twg bb prs merge …`, from the build states of the PR's last commit."""
    w, repo = take_repo(w, "-r")
    if len(w) < 4 or os.path.basename(w[0]) != "twg" or w[1] not in ("bitbucket", "bb") or w[2] not in ("pull-requests", "prs") \
            or w[3] != "merge" or "--help" in w:
        return None
    named = next((w[i + 1] if x == "--pull-request" else x[15:] for i, x in enumerate(w)
                  if x.startswith("--pull-request=") or (x == "--pull-request" and i + 1 < len(w))), "")
    m = re.search(r"(\d+)/?$", named or first_word(w[4:]))
    if not m:
        raise RuntimeError("명령에 PR 번호가 없습니다")
    twg = os.path.expanduser(conf.get("twg") or "twg")
    o = run([twg if os.path.exists(twg) else "twg", "bb", "prs", "get", m.group(1), "--statuses", "-o", "json"] + (["--repo", repo] if repo else []), cwd)
    head = ((o.get("source") or {}).get("commit") or {}).get("hash", "")
    return [(s.get("name") or "?", s.get("state") == "SUCCESSFUL") for s in o.get("_statuses") or []
            if head and (s.get("commit") or {}).get("hash", "").startswith(head)]


def merge(d, conf, tool):
    read = {"gh": gh_checks, "twg": twg_checks}.get(tool)
    cmd = (d.get("tool_input") or {}).get("command") or ""
    if not read or "merge" not in cmd:
        return
    cwd = d.get("cwd") or os.getcwd()
    for w in segments(cmd):
        allowed = False
        while w and (w[0] in LEADING or re.match(r"\w+=", w[0])):
            allowed |= w[0] == "MERGE_OK=user"
            w = w[1:]
        if len(w) > 1 and w[0] == "cd":
            cwd = os.path.join(cwd, os.path.expanduser(w[1]))
            continue
        if allowed or not w:
            continue
        try:
            checks = read(w, cwd, conf)
        except Exception as e:
            why = f"PR 검사 결과를 읽지 못했습니다({str(e) or type(e).__name__})."
        else:
            if checks is None:
                continue
            failed = [n for n, passed in checks if not passed]
            if checks and not failed:
                continue
            why = ("통과하지 않았거나 아직 도는 검사가 있습니다: " + ", ".join(failed[:6]) + ".") if checks else "PR 의 마지막 커밋에 검사 결과가 없습니다."
        print("합치기 전 확인: " + why + " 검사가 도는 중이면 기다리고, 실패했으면 고친 뒤 다시 돌리세요. 사용자가 그래도 합치라고 한 경우에만 "
              "명령 앞에 MERGE_OK=user 를 붙이세요. " + ("명령에 든 변수는 읽지 못하니 폴더와 PR 번호를 그대로 적으세요. " if "$" in cmd else "") + "자동 검사가 없는 저장소면 이 장치를 끌지 사용자에게 물으세요.", file=sys.stderr)
        sys.exit(2)


# --- ask

def ask(d, conf, _):
    if not_lead(d, conf):
        return
    heads = [str(q.get("header") or "") for q in (d.get("tool_input") or {}).get("questions") or []]
    bad = [h for h in heads if not h.startswith(KINDS)]
    if bad:
        out({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason":
             "묻기 전 확인: 사용자가 정할 일인지 적혀 있지 않습니다(" + ", ".join(f"「{h}」" for h in bad) + "). 추천이 있고 되돌리기 쉬우면 "
             "스스로 정하고 「정함: … (바꾸려면 말씀해 주세요)」로 알리세요. 사용자가 정할 일이면 header 를 " + " · ".join(KINDS) + " 중 하나로 시작하세요."}})


# --- words

def words(d, conf, _):
    if d.get("stop_hook_active") or not_lead(d, conf):
        return
    reply = d.get("last_assistant_message") or ""
    if not reply:
        for e in entries(d.get("transcript_path")):
            if e.get("type") == "user" and words_of(e).strip():
                reply = ""
            elif e.get("type") == "assistant":
                reply = words_of(e).strip() or reply
    code = re.compile(r"```.*?```|`[^`\n]*`", re.S)
    prose, found = code.sub("", reply), []
    try:
        with open(os.path.join(HERE, "plain-words.txt"), encoding="utf-8") as f:
            lines = f.read().split("\n")
    except OSError:
        lines = []
    for ln in lines:
        pat, _tab, why = ln.partition("\t")
        if not pat.strip() or pat.startswith("#"):
            continue
        try:
            m = re.search(pat, prose)
        except re.error:
            continue
        if m and m.group(0):
            found.append(f"「{m.group(0)}」: {why or '풀어 쓰세요'}")
    # only a line that is the heading 「정할 것」 itself, not the words in a sentence (the board's md.js ASKH, the same line)
    part = ASKH.split(reply, maxsplit=1)
    if len(part) == 2:  # the questions end where the next part of the answer starts (a heading, a bold line)
        part[1] = NEXTH.split(part[1], maxsplit=1)[0]
    for item in re.findall(r"^\s*\d+\.\s*(.+(?:\n(?!\s*\d+\.).*)*)", part[1], flags=re.M) if len(part) == 2 else []:
        head = item.split("\n")[0]
        if not any(k in item for k in KINDS):
            found.append(f"정할 것 「{head[:40]}」: 사용자가 정할 까닭({' · '.join(KINDS)})이 없습니다. 아니면 스스로 정하고 「정함」으로 알리세요")
        if re.search(r"(?<![0-9A-Za-z])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}(?![0-9A-Za-z])", code.sub("", head)):
            found.append(f"정할 것 「{head[:40]}」: 커밋 번호 대신 무엇을 정하는지 쓰세요")
    if found:
        out({"decision": "block", "reason": "방금 보낸 답 확인: " + " / ".join(found[:6]) + ". 다른 도구를 쓰지 말고 바로, 고친 한두 줄만 다시 보내세요."})


if __name__ == "__main__":
    try:
        name = sys.argv[1]
        conf = load(os.path.join(BOARD, "config.json"), {})
        on = (conf.get("guards") or {}).get(name) if conf.get("lead_rules") else None
        if on:
            {"handoff": handoff, "merge": merge, "ask": ask, "words": words}[name](json.load(sys.stdin), conf, on)
    except Exception:
        pass
