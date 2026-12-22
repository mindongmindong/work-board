"""The board's links to the lead, the workers and Bitbucket: finds their values, checks them, records the lead's window.

  board.sh doctor             one line per link (됨 / 안 됨 / 안 씀); reads only; exit 1 when a needed one is missing
  board.sh lead [address]     records this window (orca mode: run it in the lead's window) as the lead's
  connect.py find <what> ...  candidates for install.sh, one 「value<TAB>words」 a line
Orca session ids are never printed whole: the last four characters only."""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.join(HERE, "config.json")
LEAD = os.path.join(HERE, "lead.txt")
HOME = os.path.expanduser("~")
SID = "orca_session_id:"
AGAIN = f"bash '{HERE}/install.sh'"
LIMIT = 20  # seconds one check may take; they run side by side
ENV = dict(os.environ, PATH="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", "/usr/bin:/bin"))
# macOS refuses these folders to a program launchd starts (EPERM, no question shown), so neither the board nor a
# folder it reads may live there
CLOSED = [os.path.join(HOME, d) for d in ("Desktop", "Documents", "Downloads", "Library/Mobile Documents")]


def conf():
    """config.json; {} when missing, None when it is not JSON."""
    try:
        c = json.load(open(CONF, encoding="utf-8"))
        return c if isinstance(c, dict) else None
    except FileNotFoundError:
        return {}
    except Exception:
        return None


def replace(path, text, mode=0o600):
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(tmp, mode)
    os.replace(tmp, path)


def save_conf(**kv):
    c = conf()
    if c is None:
        return False
    c.update(kv)
    replace(CONF, json.dumps(c, ensure_ascii=False, indent=1))
    return True


def closed(path):
    p = os.path.realpath(os.path.expanduser(path or ""))
    return bool(path) and any(p == d or p.startswith(d + os.sep) for d in map(os.path.realpath, CLOSED))


def ago(sec):
    if sec < 90:
        return "방금"
    for n, w in ((86400, "일"), (3600, "시간"), (60, "분")):
        if sec >= n:
            return f"{int(sec // n)}{w} 전"
    return "방금"


# ---------- Orca ----------

def orca_bin(c):
    return os.path.expanduser(c.get("orca") or "/Applications/Orca.app/Contents/Resources/bin/orca")


def orca(c, *args, timeout=10):
    """The result of an Orca command, None when Orca is missing, off, or refuses."""
    try:
        r = subprocess.run([orca_bin(c), *args, "--json"], capture_output=True, text=True, timeout=timeout, env=ENV)
        d = json.loads(r.stdout)
        return d.get("result") if d.get("ok") else None
    except Exception:
        return None


def workers_of(c, timeout=10):
    r = orca(c, "orchestration", "worker-list", "--limit", "100", "--full", timeout=timeout)
    return None if r is None else r.get("workers") or []


def worker_ids(ws):
    """Session ids of the windows Orca started as workers (a worker may sit in the lead's own folder)."""
    return {m for w in ws for m in re.findall(r"^structured:(.+)$", str((w.get("resource") or {}).get("endpointIncarnation") or ""))}


def windows(c, timeout=10):
    """Every agent window that is not a worker, newest first; None when Orca does not answer."""
    r, ws = orca(c, "agent", "list", timeout=timeout), workers_of(c, timeout)
    if r is None or ws is None:
        return None
    skip = worker_ids(ws)
    out = []
    for a in r.get("agents") or []:
        i = a.get("orcaSessionId")
        if i and i not in skip:
            w = a.get("worktreeId") or ""
            out.append({"id": i, "folder": w.split("::", 1)[1] if "::" in w else "", "place": a.get("workspace") or "",
                        "title": " ".join((a.get("title") or "이름 없음").split())[:40], "at": (a.get("updatedAt") or 0) / 1000})
    return sorted(out, key=lambda a: -a["at"])


def inside(folder, project):
    return bool(folder) and bool(project) and os.path.realpath(folder) == os.path.realpath(os.path.expanduser(project))


def lead_id(c):
    try:
        v = open(LEAD, encoding="utf-8").read().strip()
    except OSError:
        v = ""
    return v or c.get("lead") or ""


def bare(addr):
    return addr[len(SID):] if addr.startswith(SID) else addr


def record_lead(c, sid):
    """Writes the lead's address, and the Run this very window coordinates (Orca answers that only to the window itself)."""
    replace(LEAD, SID + bare(sid) + "\n")
    return record_run(c) if bare(sid) == os.environ.get("ORCA_AGENT_SESSION_ID") else ""


def record_run(c):
    run = (orca(c, "orchestration", "run-current", timeout=4) or {}).get("runId") or ""
    if run and run != c.get("run"):
        save_conf(run=run)
    return run


# ---------- candidates for install.sh ----------

def folder_name(path):
    return re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(path))  # how Claude Code names a project's transcript folder


def lead_log(project):
    """Where the lead's Claude Code keeps its transcripts, as a glob: the place with the newest one, or the usual place."""
    n = folder_name(project)
    usual = os.path.join(HOME, ".claude", "projects", n)
    orcas = os.path.join(HOME, "Library/Application Support/orca/claude-profiles/*/home/projects", n)
    own = os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(HOME, ".claude"), "projects", n)
    best, at = os.path.join(usual, "*.jsonl"), 0
    for d in (usual, orcas) + (() if "/claude-profiles/" in own else (own,)):
        t = max((os.path.getmtime(f) for f in glob.glob(os.path.join(d, "*.jsonl"))), default=0)
        if t > at:  # Orca's profiles usually link to the usual place: the same files, so the first one stays
            best, at = os.path.join(d, "*.jsonl"), t
    return best


def git(path, *args):
    try:
        return subprocess.run(["git", "-C", os.path.expanduser(path), *args], capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return ""


def worktrees(project, mode):
    """plain: the project's repository. orca: the folder Orca makes that repository's worktrees in."""
    if mode == "orca":
        mine = [ln[9:] for ln in git(project, "worktree", "list", "--porcelain").splitlines() if ln.startswith("worktree ")]
        ups = [os.path.dirname(p) for p in mine[1:]]  # the first one is the main checkout
        if ups:
            return max(set(ups), key=ups.count)
    return git(project, "rev-parse", "--show-toplevel")


def find(what, *a):
    c = conf() or {}
    if os.environ.get("BOARD_ORCA"):
        c["orca"] = os.environ["BOARD_ORCA"]
    if what == "project":
        print(project_of(c))
    elif what == "projects":
        seen = []
        for w in windows(c) or []:
            f = w["folder"]
            if f and os.path.isdir(f) and f not in seen and not inside(f, HERE) and not inside(f, HOME):
                seen.append(f)
                print(f"{f}\t{w['place'] or os.path.basename(f)} · {f} · {ago(time.time() - w['at'])}")
    elif what == "leads":
        ws = windows(c) or []
        near = [w for w in ws if inside(w["folder"], a[0])]
        for w in near or ws:
            print(f"{SID}{w['id']}\t「{w['title']}」 · {w['folder'] or w['place']} · {ago(time.time() - w['at'])}")
    elif what == "runs":
        live = {}
        for w in workers_of(c) or []:
            if ((w.get("projection") or {}).get("liveness") or {}).get("verdict") == "live":
                live[w.get("runId")] = live.get(w.get("runId"), 0) + 1
        runs = [r for r in (orca(c, "orchestration", "run-list", "--limit", "30", "--full") or {}).get("runs") or [] if not r.get("legacy")]
        runs.sort(key=lambda r: (live.get(r["id"], 0), r.get("updated_at") or ""), reverse=True)
        for r in runs[:8]:
            words = " ".join((r.get("objective") or "이름 없음").split())[:50]
            print(f"{r['id']}\t「{words}」 · 마지막 바뀜 {(r.get('updated_at') or '')[:10]} · 지금 일하는 팀원 {live.get(r['id'], 0)}")
    elif what == "repo":
        m = re.search(r"bitbucket\.org[:/]+([^/]+/[^/]+?)(\.git)?$", git(a[0], "remote", "get-url", "origin"))
        if m:
            print(m.group(1))
    elif what == "names":
        import server
        server.REPO, server.TWG = a[0], os.environ.get("BOARD_TWG") or server.TWG
        names = [((p.get("author") or {}).get("display_name") or "") for p in server.bb_open_prs() or []]
        for n in sorted({n for n in names if n}, key=lambda n: -names.count(n))[:12]:
            print(f"{n}\t{n} · 열린 PR {names.count(n)}개")
    elif what == "worktrees":
        print(worktrees(a[0], a[1]))
    elif what == "lead_log":
        print(lead_log(a[0]))


# ---------- doctor ----------

def yes(text):
    return "ok", text, ""


def no(text, fix):
    return "no", text, fix


def off(text):
    return "off", text, ""


def project_of(c):
    """The lead's project folder; a board installed before "project" was kept: the folder of the lead's window."""
    if c.get("project"):
        return os.path.expanduser(c["project"])
    if "project" not in c and c.get("agents") == "orca":
        return next((w["folder"] for w in windows(c) or [] if w["id"] == bare(lead_id(c))), "")
    return ""


def check_server(c):
    port = c.get("port") or 7050
    url = f"http://127.0.0.1:{port}/"
    if closed(HERE):
        return no("폴더가 맥이 막는 자리(데스크탑 · 문서 · 다운로드 · iCloud)에 있음", f"mv '{HERE}' ~/work-board && bash ~/work-board/install.sh")
    for _ in range(3):  # the file may change between the two reads
        try:
            got = urllib.request.urlopen(url + "status.json", timeout=5).read()
        except urllib.error.HTTPError:
            return no(f"포트 {port}를 다른 프로그램이 씀", f"BOARD_PORT={port + 1} {AGAIN}")
        except Exception:
            return no(f"꺼져 있음({url})", f"{AGAIN} (그래도 안 되면 {HERE}/server.log 를 보세요)")
        try:
            if got == open(os.path.join(HERE, "status.json"), "rb").read():
                return yes(url)
        except OSError:
            pass
        time.sleep(0.3)
    return no(f"포트 {port}를 다른 폴더의 현황판이나 다른 프로그램이 씀", f"BOARD_PORT={port + 1} {AGAIN}")


def wanted_hooks(c):
    """(event, file) the lead's project must have."""
    w = [("Stop", "mirror-hook.py"), ("SessionStart", "lead-hook.py"), ("UserPromptSubmit", "lead-hook.py")]
    if c.get("agents") != "orca" and c.get("deliver") != "tmux":
        w += [("Stop", "inbox-hook.py"), ("UserPromptSubmit", "inbox-hook.py")]
    return w


def check_hook(c):
    proj = project_of(c)
    if not proj:
        if c.get("agents") != "orca" and c.get("deliver") == "tmux" and "project" in c:
            return off("팀장 프로젝트를 비워 둠(팀장이 reply.sh 로 직접 답함)")
        return no("팀장이 일하는 프로젝트 폴더를 모름", AGAIN)
    p = os.path.join(proj, ".claude", "settings.local.json")
    if not os.path.isdir(proj):
        return no(f"팀장 프로젝트 폴더가 없음({proj})", AGAIN)
    try:
        d = json.load(open(p, encoding="utf-8"))
        hooks = d.get("hooks") or {}
        have = {(ev, h.get("command") or "") for ev in hooks for g in hooks[ev] for h in g.get("hooks", [])}
    except FileNotFoundError:
        return no(f"훅이 없음({proj})", AGAIN)
    except Exception:
        return no(f"설정 파일이 올바른 JSON 이 아님({p})", "그 파일의 쉼표 · 괄호를 고친 뒤 " + AGAIN)
    if d.get("disableAllHooks"):
        return no("팀장 프로젝트가 훅을 모두 꺼 둠", f"{p} 에서 disableAllHooks 를 지우세요")
    miss = sorted({f for ev, f in wanted_hooks(c) if not any(e == ev and os.path.join(HERE, f) in cmd for e, cmd in have)})
    if miss:
        return no("빠진 훅: " + ", ".join(miss), AGAIN)
    return yes(proj)


def unread():
    try:
        n = sum(1 for ln in open(os.path.join(HERE, "inbox.jsonl"), encoding="utf-8") if ln.strip())
    except OSError:
        return 0
    try:
        return max(0, n - int(open(os.path.join(HERE, "inbox.cursor")).read().strip() or 0))
    except Exception:
        return n


ORCA_OFF = "Orca 앱을 켜고 다시 점검하세요"


def check_lead(c):
    if c.get("agents") == "orca":
        addr = lead_id(c)
        here = f"팀장 창에 아무 말이나 한 번 하세요(저절로 적힘). 그래도 안 되면 팀장에게 「{HERE}/board.sh lead 실행해 줘」"
        if not addr:
            return no("팀장 창 주소가 비어 있음", here)
        if not os.access(orca_bin(c), os.X_OK):
            return no("Orca 명령이 없음", "Orca 앱을 설치한 뒤 " + AGAIN)
        if addr.startswith("term_"):
            r = orca(c, "terminal", "show", "--terminal", addr)
            return yes(f"터미널 …{addr[-4:]}") if r else no(f"적힌 터미널(…{addr[-4:]})이 없음", here)
        r = orca(c, "agent", "list")
        if r is None:
            return no("Orca 의 창 목록을 읽지 못함", ORCA_OFF)
        a = next((x for x in r.get("agents") or [] if x.get("orcaSessionId") == bare(addr)), None)
        if not a:
            return no(f"적힌 팀장 창(…{addr[-4:]})이 닫혔음", here)
        if bare(addr) in worker_ids(workers_of(c) or []):
            return no(f"적힌 창(…{addr[-4:]})이 팀장이 아니라 팀원 창임", f"팀장에게 「{HERE}/board.sh lead 실행해 줘」")
        at, proj = (a.get("worktreeId") or "").split("::", 1)[1:], os.path.realpath(os.path.expanduser(c.get("project") or "/"))
        if at and not (os.path.realpath(at[0]) + os.sep).startswith(proj.rstrip(os.sep) + os.sep):
            return no(f"팀장 창(…{addr[-4:]})이 다른 폴더({at[0]})에 열려 있어 훅이 안 돎", f"{proj} 에서 팀장 창을 열거나, 폴더를 바꾸려면 {AGAIN} --all")
        return yes(f"「{' '.join((a.get('title') or '이름 없음').split())[:30]}」 창(…{addr[-4:]})")
    if c.get("deliver") == "tmux":
        t = c.get("tmux_target") or "lead"
        if not shutil.which("tmux", path=ENV["PATH"]):
            return no("tmux 가 없음", "brew install tmux")
        r = subprocess.run(["tmux", "list-panes", "-t", t], capture_output=True, text=True, timeout=10, env=ENV)
        if r.returncode:
            return no(f"tmux 창 「{t}」이 없음", f"tmux new -s {t} 로 만들고 그 안에서 팀장을 띄우거나, 다른 이름이면 {AGAIN}")
        return yes(f"tmux 창 「{t}」")
    if check_hook(c)[0] != "ok":
        return no("받은 말을 보여 줄 훅이 없음", AGAIN)
    n = unread()
    how = "팀장이 다음에 말할 때 보임"
    if os.access(orca_bin(c), os.X_OK):
        how += f". Orca 창에는 바로 안 보임(보이게 하려면 {AGAIN} 을 다시 실행해 Orca 방식으로)"
    return yes(how + (f" · 아직 안 읽은 말 {n}개(팀장 창에 아무 말이나 한 번 하세요)" if n else ""))


def check_workers(c):
    if c.get("agents") != "orca":
        try:
            n = len(json.load(open(os.path.join(HERE, "agents.json"), encoding="utf-8")))
        except FileNotFoundError:
            n = 0
        except Exception:
            return no("팀원 기록(agents.json)이 깨짐", f"rm '{HERE}/agents.json' (팀원이 다시 알리면 새로 생김)")
        return yes(f"지금까지 알린 팀원 {n}명" if n else "아직 알린 팀원 없음(팀원이 board.sh 로 알리면 보임)")
    if not os.access(orca_bin(c), os.X_OK):
        return no("Orca 명령이 없음", "Orca 앱을 설치한 뒤 " + AGAIN)
    run = c.get("run")
    if not run:
        if orca(c, "status") is None:
            return no("Orca 가 답하지 않음", ORCA_OFF)
        return no("팀장의 Orca 실행(run) 번호가 비어 있음", f"팀장에게 「Orca 실행이 없으면 만들고 {HERE}/board.sh lead 실행해 줘」")
    if orca(c, "orchestration", "run-show", "--id", run) is None:
        if orca(c, "status") is None:
            return no("Orca 가 답하지 않음", ORCA_OFF)
        return no(f"적힌 실행(…{run[-4:]})이 이 Orca 에 없음", f"팀장에게 「{HERE}/board.sh lead 실행해 줘」")
    r = orca(c, "orchestration", "worker-list", "--run", run)
    if r is None:
        return no("팀원 목록을 읽지 못함", ORCA_OFF)
    return yes(f"지금 켜진 팀원 {sum(1 for w in r.get('workers') or [] if w.get('liveness') == 'live')}명")


def check_folders(c):
    wt = os.path.expanduser(c.get("worktrees") or "")
    if not wt:
        return off("팀원 폴더를 안 적음")
    if closed(wt):
        return no(f"맥이 막는 자리라 서버가 못 읽음({wt})", "저장소를 홈 폴더 바로 아래처럼 다른 자리로 옮긴 뒤 " + AGAIN)
    if not os.path.isdir(wt):
        return no(f"폴더가 없음({wt})", AGAIN)
    import server
    n = len(server.worktree_list())
    if n:
        return yes(f"{wt} · 가지가 있는 작업 폴더 {n}개")
    return no(f"git 저장소가 안 보임({wt})", AGAIN)


def check_bitbucket(c):
    if not c.get("repo"):
        return off("저장소를 안 적음(PR · 파이프라인 안 봄)")
    if not c.get("me"):
        return no("내 이름이 비어 내 PR 이 하나도 안 보임", AGAIN)
    import server
    if not os.path.exists(server.BB_AUTH) and not os.access(server.TWG, os.X_OK):
        return no("Bitbucket 을 읽는 도구(twg)가 없음", "twg 를 설치하고 twg login 한 뒤 " + AGAIN)
    prs = server.bb_open_prs()
    if not isinstance(prs, list):
        how = f"토큰 파일({server.BB_AUTH})이 맞는지 보세요" if os.path.exists(server.BB_AUTH) else "twg login 을 다시 하고, 저장소 이름이 맞는지 보세요"
        return no(f"{c['repo']} 를 읽지 못함", how)
    n = sum(1 for p in prs if (p.get("author") or {}).get("display_name") == c["me"])
    return yes(f"{c['repo']} · 내 열린 PR {n}개" + ("" if n else f"(있는데 0개면 「{c['me']}」이 Bitbucket 표시 이름과 다른 것)"))


def check_lead_log(c):
    pat = os.path.expanduser(c.get("lead_log") or "")
    if not pat:
        return off("팀장 대화 기록 자리를 안 적음")
    files = glob.glob(os.path.join(pat, "*.jsonl") if os.path.isdir(pat) else pat)
    if not files:
        return no("팀장 대화 기록이 아직 없음", "팀장 창에서 한 번 말하면 생깁니다. 그 뒤에도 안 되면 " + AGAIN)
    return yes(f"마지막 기록 {ago(time.time() - max(map(os.path.getmtime, files)))}")


def check_cards(c):
    p = os.path.join(HERE, "status.json")
    try:
        d = json.load(open(p, encoding="utf-8"))
        items = d["items"]
        assert isinstance(items, list)
    except FileNotFoundError:
        return no("카드 파일이 없음", f"cp '{HERE}/status.example.json' '{p}'")
    except json.JSONDecodeError as e:
        return no(f"카드 파일이 올바른 JSON 이 아님({e.lineno}째 줄)", f"팀장에게 「{p} 를 고쳐 줘」")
    except Exception:
        return no("카드 파일에 items 목록이 없음", f"팀장에게 「{p} 를 고쳐 줘」")
    import server
    ks, bad, seen = server.kinds(), [], set()
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            bad.append(f"{i + 1}째 카드가 {{…}} 모양이 아님")
            continue
        n = it.get("no")
        name = f"{n}번" if isinstance(n, int) else f"{i + 1}째 카드"
        if not isinstance(n, int) or isinstance(n, bool):
            bad.append(f"{name}: 번호(no)가 숫자가 아님")
        elif n in seen:
            bad.append(f"{name}: 번호가 겹침")
        seen.add(n if isinstance(n, int) else None)
        if it.get("state") not in server.STATES:
            bad.append(f"{name}: 없는 상태 「{it.get('state')}」")
        if it.get("kind") and it["kind"] not in ks:
            bad.append(f"{name}: 없는 종류 「{it['kind']}」")
        for k in ("pr", "dispatch", "workers", "after", "links", "options", "chats"):
            if it.get(k) and not isinstance(it[k], list):
                bad.append(f"{name}: {k} 칸이 목록([…])이 아님")
        if isinstance(it.get("links"), list) and any(not isinstance(x, dict) or not x.get("href") for x in it["links"]):
            bad.append(f"{name}: 주소(href)가 없는 링크")
    if bad:
        return no(" / ".join(bad[:4]) + (f" / 그 밖에 {len(bad) - 4}개" if len(bad) > 4 else ""), f"팀장에게 「{p} 를 AGENTS.md 1절대로 고쳐 줘」")
    return yes(f"{sum(1 for it in items if it['no'] > 0)}장")


# key, name on screen, needed, check
CHECKS = [("server", "서버", True, check_server), ("hook", "팀장 훅", True, check_hook), ("lead", "팀장에게 말 보내기", True, check_lead),
          ("workers", "팀원 목록", True, check_workers), ("cards", "카드 파일", True, check_cards),
          ("folders", "팀원 폴더", False, check_folders), ("bitbucket", "Bitbucket 읽기", False, check_bitbucket),
          ("lead_log", "팀장이 하는 일 보이기", False, check_lead_log)]


def run_checks(skip=()):
    c = conf()
    if c is None:
        return [("config", "설정 파일", True, "no", "config.json 이 올바른 JSON 이 아님", f"쉼표 · 괄호를 고치거나, 지우고 {AGAIN}")]
    todo = [x for x in CHECKS if x[0] not in skip]
    got = {}

    def one(key, fn):
        try:
            got[key] = fn(c)
        except Exception as e:
            got[key] = no(f"점검하다 멈춤({type(e).__name__})", f"config.json 의 값을 보거나 {AGAIN}")

    ts = [threading.Thread(target=one, args=(k, fn), daemon=True) for k, _, _, fn in todo]
    end = time.time() + LIMIT
    for t in ts:
        t.start()
    for t in ts:
        t.join(max(0, end - time.time()))
    late = no(f"{LIMIT}초 안에 답이 없음", "인터넷 · Orca 를 보고 다시 점검하세요")
    return [(k, name, need) + got.get(k, late) for k, name, need, _ in todo]


def doctor():
    rows = run_checks()
    for _, name, need, st, text, fix in rows:
        word = {"ok": "됨   ", "no": "안 됨", "off": "안 씀"}[st]
        print(f"{word}  {name}: {text}" + ("" if need or st != "no" else " (없어도 현황판은 됨)"))
        if fix:
            print(f"       → {fix}")
    bad = [r for r in rows if r[3] == "no"]
    print("\n" + ("아직 연결 안 됨: " + " · ".join(r[1] for r in bad) if bad else "모두 연결됐습니다."))
    return 1 if any(r[2] for r in bad) else 0


# ---------- board.sh lead ----------

def lead_cmd(args):
    c = conf()
    if not c:
        print(f"설정이 없습니다. 먼저 설치하세요: {AGAIN}", file=sys.stderr)
        return 1
    if c.get("agents") != "orca":
        print("plain 방식에는 창 주소가 없습니다. 팀장 프로젝트 폴더에서 연 창이 팀장입니다.")
        return 0
    ws = windows(c)
    if ws is None:
        print("Orca 의 창 목록을 읽지 못했습니다. " + ORCA_OFF + ".", file=sys.stderr)
        return 1
    ids = {w["id"]: w for w in ws}
    sid = bare(args[0]) if args else os.environ.get("ORCA_AGENT_SESSION_ID") or ""
    if not sid and sys.stdin.isatty():
        near = [w for w in ws if inside(w["folder"], project_of(c))] or ws
        for i, w in enumerate(near, 1):
            print(f"  {i}) 「{w['title']}」 · {w['folder'] or w['place']} · {ago(time.time() - w['at'])}")
        a = input("팀장 창 번호: ").strip()
        sid = near[int(a) - 1]["id"] if a.isdigit() and 0 < int(a) <= len(near) else ""
    if sid not in ids:
        print("이 창은 팀장으로 적을 수 없습니다(팀원 창이거나 Orca 에 없는 창). 팀장 창에서 실행하세요.", file=sys.stderr)
        return 1
    run = record_lead(c, sid)
    print(f"팀장 창을 적었습니다: 「{ids[sid]['title']}」(…{sid[-4:]})")
    if run:
        print(f"Orca 실행도 적었습니다(…{run[-4:]}).")
    elif not c.get("run"):
        print("Orca 실행(run)이 아직 없습니다. 실행을 만든 뒤(orca orchestration run-create) 이 명령을 다시 실행하세요.")
    return 0


if __name__ == "__main__":
    cmd, rest = (sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
    sys.dont_write_bytecode = True
    if cmd == "doctor":
        rc = doctor()
    elif cmd == "lead":
        rc = lead_cmd(rest)
    elif cmd == "find":
        rc = find(*rest) or 0
    elif cmd == "up":  # is this folder's server already running?
        rc = 0 if check_server(conf() or {})[0] == "ok" else 1
    elif cmd == "bad":  # for install.sh: which links to ask about again
        rc = print(" ".join(r[0] for r in run_checks(skip=("server", "cards")) if r[3] == "no")) or 0
    else:
        print(__doc__, file=sys.stderr)
        rc = 2
    sys.stdout.flush()
    os._exit(rc)  # a check that never answered must not hold the exit
